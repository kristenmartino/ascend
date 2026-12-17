import {emailIn,validEmail} from '../delivery.mjs'

// Reuse the application address in both generators without mutating the
// connected file. Profile version is supplied by the file, so a second file
// with the same version must still start an empty preview.
export function forApplication(profile,email){
  const prior=emailIn(profile?.contact)
  return prior&&validEmail(email)?{...profile,contact:profile.contact.replace(prior,()=>email)}:profile
}
export function nextSession(previous,profile,email){
  if(previous&&previous.profile===profile&&previous.email===email)return previous
  return {profile,email,serial:(previous?.serial??0)+1}
}
