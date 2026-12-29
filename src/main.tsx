import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { captureInstallPrompt } from './pwa/install-prompt'
import './styles.css'

// Captura o convite de instalação desde o início; a interface mostra o
// botão "Instalar" quando o navegador oferecer (ver settings-ui.tsx).
captureInstallPrompt()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
