#!/bin/sh
# Started on sandbox boot by tini, which runs as PID 1.
# See src/sandbox/builtin-vm.ts for how this is configured.
#
# Usage: sandbox-boot <sandbox-guest port>
#
# Keeps sandbox-guest connected to host. It exits when host closes the connection
# or can't be reached, so it is restarted after a short delay.

# Init inherits image's environment, but HOME is /. Match what commands
# executed in sandbox get.
HOME=$(getent passwd "$(id -u)" | cut -d: -f6)
export HOME

while true; do
    sandbox-guest vsock "$1"
    sleep 1
done
