#!/bin/sh
# Kunlik zaxira (cron): 0 4 * * * /opt/chat-arxiv/deploy/backup.sh
# ENC_KEY (.env) ni alohida, boshqa joyda saqlang: usiz zaxira ochilmaydi.
set -eu
cd "$(dirname "$0")/.."
mkdir -p data/backup
f="data/backup/arxiv-$(date +%F).db"
rm -f "$f"
node -e "new (require('node:sqlite').DatabaseSync)('data/arxiv.db').exec(\"VACUUM INTO '$f'\")"
find data/backup -name 'arxiv-*.db' -mtime +7 -delete
