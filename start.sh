#!/bin/bash

# Run the CollaborAIt project
# Usage: ./start.sh [--debug]

DEBUG_FLAG=false
if [ "$1" = "--debug" ] || [ "$1" = "-d" ]; then
	DEBUG_FLAG=true
fi

export LM_STUDIO_MODEL="glm-z1-9b-0414"
export LM_STUDIO_TEMPERATURE=0.7
export LM_STUDIO_MAX_TOKENS=40000
export LM_STUDIO_TOP_P=0.95
export LM_STUDIO_STREAM=false

if [ "$DEBUG_FLAG" = true ]; then
	echo "Starting CollaborAIt project in DEBUG mode with LM_STUDIO_MODEL=${LM_STUDIO_MODEL} and default params..."
	npm run startd
else
	echo "Starting CollaborAIt project with LM_STUDIO_MODEL=${LM_STUDIO_MODEL} and default params..."
	npm run start
fi