import { DashboardSkeleton } from '@/components/ui/SharedUI';

export default function Loading() {
  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8 max-w-7xl mx-auto">
      <DashboardSkeleton />
    </div>
  );
}
