import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorMessage } from '../api/errors'
import { useAuth } from '../auth/AuthProvider'
import { CHANGE_PASSWORD_PATH } from '../auth/guards'
import { useToast } from '../ui/Toast'

/** Actions du compte : partagées par la barre latérale et le menu « Plus » du téléphone. */
export function useAccountActions() {
  const { logout, logoutAll } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const onLogoutAll = async () => {
    setBusy(true)
    try {
      await logoutAll()
    } catch (err) {
      setBusy(false)
      toast.show(errorMessage(err), 'error')
    }
  }
  return { busy, logout, logoutAll: onLogoutAll, changePassword: () => navigate(CHANGE_PASSWORD_PATH) }
}
