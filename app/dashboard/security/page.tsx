"use client";
import { ComingSoonModule } from '@/components/ComingSoonModule';
import { ShieldAlert } from 'lucide-react';

export default function SecurityPage() {
  return (
    <ComingSoonModule 
      title="Security Alerts" 
      icon={ShieldAlert} 
      description="A view of security events and account alerts."
    />
  );
}
