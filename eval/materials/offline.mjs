import net from 'node:net'
import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import dns from 'node:dns'
import dgram from 'node:dgram'
import http2 from 'node:http2'
import {syncBuiltinESMExports} from 'node:module'

export let attempts=0
function deny(){
  attempts++
  throw Error('offline fixture')
}
for(const target of [net,net.Socket.prototype,tls,http,https,dns,dns.promises,dgram,http2,globalThis]){
  for(const key of ['connect','createConnection','get','request','lookup','createSocket','fetch','WebSocket',...Object.keys(target).filter(k=>k.startsWith('resolve'))]){
    if(typeof target[key]==='function')Object.defineProperty(target,key,{value:deny})
  }
}
syncBuiltinESMExports()
