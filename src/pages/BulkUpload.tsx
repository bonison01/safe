// 📁 safesight/src/pages/BulkUpload.tsx
// Bulk upload now lives on the invoice page (Bulk upload button), where the uploaded lines go
// straight onto the invoice. This old address opens it there.
import { Navigate } from "react-router-dom";

const BulkUpload = () => <Navigate to="/invoices?bulk=1" replace />;

export default BulkUpload;
