#!/bin/bash
# Szablon dla paczki .pacman; ${...} podstawia electron-builder.
ln -sf '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
# Domyślny skrypt sprawdza przestrzenie nazw jako root, a zwykły użytkownik może ich nie mieć (np. linux-hardened).
# Z tym prawem izolacja procesów działa w obu przypadkach.
chmod 4755 '/opt/${sanitizedProductName}/chrome-sandbox'
if hash update-desktop-database 2>/dev/null; then update-desktop-database /usr/share/applications || true; fi
