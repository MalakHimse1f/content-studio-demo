#!/bin/zsh -l
cd -- "${0:A:h}" || exit 1
export PATH="$PWD/runtime:$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
./runtime/node server/src/main.ts --portable
status=$?
if (( status != 0 )); then
  read "?Press Return to close this window."
fi
exit "$status"
