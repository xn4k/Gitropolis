import { initializeApp } from 'firebase/app'
import { GithubAuthProvider, initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithPopup, signOut } from 'firebase/auth'

async function setup() {
  const config = await (await fetch('/__/firebase/init.json')).json()
  if (config.projectId !== 'gitropolis-xn4k' || config.authDomain !== 'gitropolis-xn4k.firebaseapp.com') throw new Error()
  return initializeAuth(initializeApp(config), { persistence: inMemoryPersistence })
}
let ready: ReturnType<typeof setup> | undefined
export async function login() {
  try {
    const auth = await (ready ??= setup())
    const result = await signInWithPopup(auth, new GithubAuthProvider(), browserPopupRedirectResolver)
    const token = GithubAuthProvider.credentialFromResult(result)?.accessToken
    await signOut(auth)
    if (!token?.startsWith('ghu_')) throw new Error()
    return token
  } catch {
    throw new Error('GitHub-Anmeldung abgebrochen oder nicht verfügbar. Erlaube Pop-ups und versuche es erneut.')
  }
}
