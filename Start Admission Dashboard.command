#!/bin/bash
# Double-click to open the Admission Dashboard with AMS applicants.
cd "$(dirname "$0")"
exec /usr/bin/env python3 ams_helper.py "$@"
