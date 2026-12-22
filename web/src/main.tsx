import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/panels.css'
import './styles/forms.css'
import './styles/shell.css'
import './styles/mobile.css'
import './styles/mobile-management.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)
