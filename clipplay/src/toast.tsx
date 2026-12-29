import { useEffect, useState } from 'react';

interface Toast { text: string; key: number; action?: { label: string; run: () => void } }
let publish: (toast: Toast) => void = () => undefined;
export const toast = (text: string, action?: Toast['action']) => publish({ text, key: Date.now(), ...(action ? { action } : {}) });

export function Toaster() {
  const [item, setItem] = useState<Toast | null>(null);
  useEffect(() => { publish = setItem; return () => { publish = () => undefined; }; }, []);
  useEffect(() => {
    if (!item) return;
    const timer = window.setTimeout(() => setItem(null), item.action ? 6000 : 2400);
    return () => window.clearTimeout(timer);
  }, [item]);
  if (!item) return null;
  return (
    <div className="toast" role="status" key={item.key}>
      {item.text}{item.action && <button onClick={() => { item.action?.run(); setItem(null); }}>{item.action.label}</button>}
    </div>
  );
}
