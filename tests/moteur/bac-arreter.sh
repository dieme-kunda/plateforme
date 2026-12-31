#!/bin/bash
for f in /var/tmp/mf/run/*.pid; do [ -f "$f" ] && kill $(cat $f) 2>/dev/null; rm -f $f; done; echo arrêté
