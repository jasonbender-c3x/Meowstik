#!/bin/bash
echo "Killing process on port 5000..."
lsof -ti:5000 | xargs kill -9
sleep 3
echo "Restarting meow.sh..."
nohup /home/runner/Meowstik/meow.sh > /dev/null 2>&1 &
