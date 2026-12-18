// The shared composer normally prioritizes employment. Preserve the writer's
// chosen independent example here, including its original scope and qualifiers.
export function leadFamily(family,first){
  const opening=first?.job==='EMP-INDEPENDENT'?'Independent project — '+first.text:undefined
  return {...family,theme:undefined,opening}
}
