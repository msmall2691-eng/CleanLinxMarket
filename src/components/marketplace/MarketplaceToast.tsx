interface MarketplaceToastProps {
  message: string | null;
}

export function MarketplaceToast({ message }: MarketplaceToastProps) {
  if (!message) return null;
  return (
    <div role="status" aria-live="polite" className="cl-toast">
      {message}
    </div>
  );
}
