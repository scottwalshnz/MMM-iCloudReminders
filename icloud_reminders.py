# SPDX-License-Identifier: GPL-3.0-or-later
"""Read the mirror's configured iCloud account over a UTF-8 JSON line stream."""

from datetime import UTC
import json
import os
from pathlib import Path
import sys

from pyicloud import PyiCloudService
from pyicloud import exceptions as icloud_errors
from pyicloud.services.reminders.exceptions import RemindersAuthError
from pyicloud.services.reminders.models import URLAttachment


class ReadError(Exception):
    """An error code safe to send to the mirror."""


def account_binding(alias):
    """Look up alias in the host account map and return (Apple ID, absolute session path) as two strings."""
    try:
        bindings = json.loads(Path(os.environ["ICLOUD_REMINDERS_ACCOUNTS_FILE"]).read_text("utf-8"))
        if not isinstance(alias, str) or not isinstance(bindings, dict):
            raise ReadError("CONFIG")
        directories = {}
        for name, binding in bindings.items():
            apple_id = binding["appleId"]
            directory = binding["cookieDirectory"]
            if not isinstance(apple_id, str) or not apple_id.strip():
                raise ReadError("CONFIG")
            if not isinstance(directory, str) or not Path(directory).is_absolute():
                raise ReadError("CONFIG")
            directories[name] = Path(directory).resolve()
        directory = directories[alias]
        # The helper queues by alias, so sharing a directory would allow concurrent session writes.
        if list(directories.values()).count(directory) != 1 or not directory.is_dir():
            raise ReadError("CONFIG")
        return bindings[alias]["appleId"], str(directory)
    except (KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        raise ReadError("CONFIG") from error


REF_FIELDS = ("id", "scope", "zoneName", "zoneOwner")


def reminder_id(value):
    """Return value as a 'Reminder/…' string, raising DATA for a non-string or empty ID."""
    if not isinstance(value, str):
        raise ReadError("DATA")
    raw_id = value.removeprefix("Reminder/")
    if not raw_id:
        raise ReadError("DATA")
    return "Reminder/" + raw_id


def reminder_url(row, owned_urls):
    """Return the first URL in row.attachment_ids found in owned_urls, a map from full attachment ID to URL.

    If none is listed, return the URL with the lowest ID in the map, or None for an empty map.
    """
    for value in row.attachment_ids:
        full_id = value if value.startswith("Attachment/") else "Attachment/" + value
        if full_id in owned_urls:
            return owned_urls[full_id]
    # Unlisted URLs have no user-defined order.
    return owned_urls[min(owned_urls)] if owned_urls else None


class ReadSession:
    """Retain the discovered list models for one refresh's fetch command."""

    def __init__(self):
        """Create an empty session ready for discovery."""
        self.request_key = None
        self.service = None
        self.models = {}

    def discover(self, alias):
        """Open the saved session for account alias and cache its active list models.

        Return {"lists": [...]} with a title and zone-aware ref for each selectable list.
        """
        apple_id, directory = account_binding(alias)
        api = PyiCloudService(apple_id=apple_id, cookie_directory=directory, authenticate=False)
        status = api.get_auth_status()
        if status["requires_2fa"] or status["requires_2sa"]:
            raise ReadError("AUTH")
        if not status["authenticated"]:
            # A failed connection can also produce this status. Reserve AUTH for an explicit challenge or credential error.
            raise ReadError("FETCH")

        service = api.reminders
        models = {}
        lists = []
        for model in service.lists():
            if model.deleted or model.is_group:
                continue
            key = (model.id, model.scope, model.zone_name, model.zone_owner)
            if not model.id.startswith("List/") or model.scope not in ("private", "shared") or key in models:
                raise ReadError("DATA")
            models[key] = model
            lists.append({"ref": dict(zip(REF_FIELDS, key)), "title": model.title})
        self.service, self.models = service, models
        return {"lists": lists}

    def fetch(self, refs):
        """Read refs, a nonempty list of zone-aware references returned by discover.

        Return {"batches": [...]} in input order. Each batch contains its ref,
        reminderIds in manual order, and the fetched reminder records.
        """
        if not isinstance(refs, list) or not refs:
            raise ReadError("DATA")
        batches = []
        for ref in refs:
            if not isinstance(ref, dict) or set(ref) != set(REF_FIELDS):
                raise ReadError("DATA")
            if not all(isinstance(ref[field], str) for field in REF_FIELDS[:3]):
                raise ReadError("DATA")
            if ref["zoneOwner"] is not None and not isinstance(ref["zoneOwner"], str):
                raise ReadError("DATA")
            key = tuple(ref[field] for field in REF_FIELDS)
            if key not in self.models:
                raise ReadError("LIST")
            model = self.models[key]
            # The pinned client follows continuation pages for this exact zone and model.
            # Include completed ancestors so the helper can determine an incomplete child's original depth.
            result = self.service.list_reminders(model, include_completed=True)
            urls_by_reminder = {}
            for attachment in result.attachments.values():
                if isinstance(attachment, URLAttachment) and attachment.url.strip():
                    urls_by_reminder.setdefault(attachment.reminder_id, {})[attachment.id] = attachment.url
            reminders = [
                {
                    "id": reminder_id(row.id),
                    "parentId": None if row.parent_reminder_id is None else reminder_id(row.parent_reminder_id),
                    "title": row.title,
                    "notes": row.desc or None,
                    "url": reminder_url(row, urls_by_reminder.get(row.id, {})),
                    "completed": row.completed,
                    "deleted": row.deleted,
                    "dueAt": (row.due_date.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
                              if row.due_date is not None else None),
                    "allDay": row.all_day,
                    "timeZone": row.time_zone,
                }
                for row in result.reminders
            ]
            batches.append({
                "ref": ref,
                "reminderIds": [reminder_id(value) for value in model.reminder_ids],
                "reminders": reminders,
            })
        return {"batches": batches}


AUTH_ERRORS = (
    RemindersAuthError,
    icloud_errors.PyiCloudAuthRequiredException, icloud_errors.PyiCloudFailedLoginException,
    icloud_errors.PyiCloud2FARequiredException, icloud_errors.PyiCloud2SARequiredException,
    icloud_errors.PyiCloudTrustedDevicePromptException, icloud_errors.PyiCloudTrustedDeviceVerificationException,
    icloud_errors.PyiCloudAcceptTermsException, icloud_errors.PyiCloudPasswordException,
    icloud_errors.PyiCloudSecurityKeyException, icloud_errors.PyiCloudNoTrustedNumberAvailable,
)


def reply_for(session, request):
    """Apply a decoded request to the ReadSession that spans discovery and fetch.

    The request supplies an account alias for discover or ordered refs for fetch.
    Return its instanceId, requestId and op with either ok=True and lists or batches,
    or ok=False and a public error code.
    """
    header = {field: request[field] for field in ("instanceId", "requestId", "op")}
    if not all(isinstance(value, str) for value in header.values()):
        raise ValueError("invalid message identifiers")
    try:
        key = (header["instanceId"], header["requestId"])
        if header["op"] == "discover" and session.service is None:
            result = session.discover(request.get("account"))
            session.request_key = key
        elif header["op"] == "fetch" and session.request_key == key:
            session.request_key = None
            result = session.fetch(request.get("refs"))
        else:
            raise ReadError("DATA")
        return {**header, "ok": True, **result}
    except ReadError as error:
        code = str(error)
    except AUTH_ERRORS:
        code = "AUTH"
    except icloud_errors.PyiCloudAPIResponseException as error:
        code = "AUTH" if str(error.code) in {"401", "421"} else "FETCH"
    except (icloud_errors.PyiCloudException, OSError):
        code = "FETCH"
    return {**header, "ok": False, "code": code}


def main():
    """Exchange newline-delimited JSON on stdin and stdout, returning status 1 for malformed input or 0 on completion."""
    session = ReadSession()
    for line in sys.stdin.buffer:
        try:
            if not line.endswith(b"\n"):
                raise ValueError("unterminated frame")
            reply = reply_for(session, json.loads(line.decode("utf-8")))
        except (ValueError, TypeError, KeyError):
            print("Invalid adapter message", file=sys.stderr)
            return 1
        print(json.dumps(reply), flush=True)
        if not reply["ok"]:
            break
    return 0


if __name__ == "__main__":
    sys.exit(main())
