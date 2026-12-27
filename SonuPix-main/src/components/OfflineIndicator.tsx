import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export default function OfflineIndicator() {
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[110] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#18120e] text-[#f5f3ef] text-xs font-semibold shadow-lg border border-white/10"
    >
      <WifiOff className="w-3.5 h-3.5 text-accent shrink-0" />
      <span>Offline mode — browser image tools remain available</span>
    </div>
  );
}
