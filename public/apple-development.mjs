import './apple-development.css'
import { registerPlugin } from '@capacitor/core'
import french from './assets/apple-signin-fr.png'
import vietnamese from './assets/apple-signin-vi.png'

const apple = registerPlugin('AppleJournal')
export const appleButton = locale => locale === 'fr' ? french : vietnamese
export const authorizeApple = () => apple.authorize()
