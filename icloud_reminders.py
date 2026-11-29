# SPDX-License-Identifier: GPL-3.0-or-later
"""Read the mirror's configured iCloud account over a UTF-8 JSON line stream."""

import json
import os
from pathlib import Path
import sys

from pyicloud import PyiCloudService
from pyicloud import exceptions as icloud_errors
from pyicloud.services.reminders.exceptions import RemindersAuthError


class ReadError(Exception):
    """An error code safe to send to the mirror."""


def account_binding(alias):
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
        if list(directories.values()).count(directory) != 1 or not directory.is_dir():
            raise ReadError("CONFIG")
        return bindings[alias]["appleId"], str(directory)
    except (KeyError, OSError, RuntimeError, TypeError, ValueError) as error:
        raise ReadError("CONFIG") from error


REF_FIELDS = ("id", "scope", "zoneName", "zoneOwner")


class ReadSession:
    def __init__(self):
        self.service = None
        self.models = {}

    def discover(self, alias):
        apple_id, directory = account_binding(alias)
        api = PyiCloudService(apple_id=apple_id, cookie_directory=directory, authenticate=False)
        status = api.get_auth_status()
        if status["requires_2fa"] or status["requires_2sa"]:
            raise ReadError("AUTH")
        if not status["authenticated"]:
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


AUTH_ERRORS = (
    RemindersAuthError,
    icloud_errors.PyiCloudAuthRequiredException, icloud_errors.PyiCloudFailedLoginException,
    icloud_errors.PyiCloud2FARequiredException, icloud_errors.PyiCloud2SARequiredException,
    icloud_errors.PyiCloudTrustedDevicePromptException, icloud_errors.PyiCloudTrustedDeviceVerificationException,
    icloud_errors.PyiCloudAcceptTermsException, icloud_errors.PyiCloudPasswordException,
    icloud_errors.PyiCloudSecurityKeyException, icloud_errors.PyiCloudNoTrustedNumberAvailable,
)


def reply_for(session, request):
    header = {field: request[field] for field in ("instanceId", "requestId", "op")}
    if not all(isinstance(value, str) for value in header.values()):
        raise ValueError("invalid message identifiers")
    try:
        if request["op"] != "discover" or session.service is not None:
            raise ReadError("DATA")
        result = session.discover(request.get("account"))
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
