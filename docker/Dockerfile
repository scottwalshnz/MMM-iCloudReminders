# check=skip=InvalidDefaultArgInFrom
# SPDX-License-Identifier: GPL-3.0-or-later

# The workflow supplies the resolved upstream index without a fallback tag.
ARG MM_BASE
FROM ${MM_BASE}
ARG MM_RUNTIME_USER

USER root
COPY requirements.lock /tmp/requirements.lock
RUN test -n "$MM_RUNTIME_USER" \
    && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else "Python 3.11 or later is required")' \
    && python3 -m venv /opt/pyicloud \
    && /opt/pyicloud/bin/python3 -m pip install --no-cache-dir --require-hashes --only-binary=:all: -r /tmp/requirements.lock

ENV PATH="/opt/pyicloud/bin:${PATH}"
LABEL org.opencontainers.image.source="https://github.com/scottwalshnz/MMM-iCloudReminders"

# Restore the exact base user so its supplementary groups still apply.
USER ${MM_RUNTIME_USER}
