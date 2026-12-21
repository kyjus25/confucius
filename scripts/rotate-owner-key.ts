#!/usr/bin/env bun
// Rotates the owner API key in the local Confucius SQLite database without
// touching cards, agents, or agent keys. Respects CONFUCIUS_DB_PATH / DATA_DIR.

import { dbPath, rotateOwnerKey } from "../server/db"

const key = rotateOwnerKey()
console.log(`Rotated owner key in ${dbPath()}`)
console.log()
console.log(key)
console.log()
console.log("Save this key now — it is stored hashed and will not be shown again.")
