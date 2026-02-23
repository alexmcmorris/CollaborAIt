#!/bin/bash

# Start in debug mode by delegating to start.sh with --debug
DIR=$(cd "$(dirname "$0")" && pwd)
exec "$DIR/start.sh" --debug
