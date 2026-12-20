"use client";
import { ComingSoonModule } from '@/components/ComingSoonModule';
import { History } from 'lucide-react';

export default function AuditPage() {
  return (
    <ComingSoonModule 
      title="Audit History" 
      icon={History} 
      description="A history of dataset uploads, exports and account actions."
    />
  );
}
