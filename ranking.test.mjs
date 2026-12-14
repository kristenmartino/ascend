import assert from 'node:assert/strict'
import {rank} from './ranking.mjs'
assert.equal(rank({a:100,b:0},{a:3,b:1}).score,75)
assert.equal(rank({a:100,b:0},{a:1,b:3}).score,25)
assert.throws(()=>rank({},{a:1}))
assert.throws(()=>rank({},{a:0}))
