import { Navigate, useLocation } from "react-router-dom";

import { useAuth } from "./AuthContext";

const PrivateRoute = ({ children, allowedRoles = [] }) => {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  const userRole = String(user.role || "user").trim().toLowerCase();
  const hasAllowedRole = allowedRoles.some(
    (allowedRole) => String(allowedRole).trim().toLowerCase() === userRole
  );

  if (allowedRoles.length && !hasAllowedRole) {
    return (
      <div className="p-6 text-center text-red-600">
        You are not authorized to view this page
      </div>
    );
  }

  return children;
};

export default PrivateRoute;