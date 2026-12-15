import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { getRoleHomePath } from '../auth/roleAccess'
import LoadingSkeleton from './LoadingSkeleton.jsx'

export default function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth()

  if (loading) return <div className="auth-loading"><LoadingSkeleton variant="page" label="Loading your workspace" /></div>
  if (!user) return <Navigate to="/login" replace />
  if (allowedRoles && !allowedRoles.includes(user.role)) return <Navigate to={getRoleHomePath(user.role)} replace />

  return children
}
