// Keep the database's exact ten-millionths through transport. Only the
// milestone index crosses the API as an integer.
const units=n=>typeof n==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(n)
export function summary(row){
  if(!units(row?.spent)||!units(row.unverified)||BigInt(row.unverified)>BigInt(row.spent)||
     !Number.isSafeInteger(row.seen)||row.seen<0)return null
  const reached=Number(BigInt(row.spent)/BigInt(100000000))
  if(row.seen>reached)return null
  return {spent:row.spent,unverified:row.unverified,seen:row.seen,reached}
}
export function cost(amount){
  const digits=String(amount).padStart(8,'0')
  return '$'+digits.slice(0,-7)+'.'+digits.slice(-7).replace(/0{1,5}$/,'').padEnd(2,'0')
}
