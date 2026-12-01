import * as React from 'react';

import { cn } from '../lib/utils';

// Plain elements, no state: an app shows an avatar per message group,
// member and voice user, and a stateful one (Radix's tracks the image's
// loading status) renders its whole subtree a second time right after
// mounting, for each of them.
//
// The fallback is always rendered, the image is laid over it and stays
// transparent until it has loaded. That is flagged on the element itself
// (data-loaded), which CSS reads: no render involved. AvatarImage has to
// come before AvatarFallback (the fallback hides through a sibling
// selector, so a see-through image does not show the initials behind it).

function Avatar({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="avatar"
      className={cn(
        'relative flex size-8 shrink-0 overflow-hidden rounded-full',
        className
      )}
      {...props}
    />
  );
}

const markLoaded = (image: HTMLImageElement) => {
  image.dataset.loaded = '';
};

// an image the browser already holds is complete as soon as it is created:
// flagged before the first paint, so it does not flash the fallback
const markIfComplete = (image: HTMLImageElement | null) => {
  if (image?.complete && image.naturalWidth > 0) markLoaded(image);
};

function AvatarImage({
  className,
  src,
  alt = '',
  onLoad,
  onError,
  ...props
}: Omit<React.ComponentProps<'img'>, 'ref'>) {
  // nothing to load: the fallback stands
  if (!src) return null;

  return (
    <img
      ref={markIfComplete}
      data-slot="avatar-image"
      src={src}
      alt={alt}
      className={cn(
        'peer absolute inset-0 aspect-square size-full opacity-0 data-[loaded]:opacity-100',
        className
      )}
      onLoad={(event) => {
        markLoaded(event.currentTarget);
        onLoad?.(event);
      }}
      onError={(event) => {
        delete event.currentTarget.dataset.loaded;
        onError?.(event);
      }}
      {...props}
    />
  );
}

function AvatarFallback({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="avatar-fallback"
      className={cn(
        'bg-muted flex size-full items-center justify-center rounded-full peer-data-[loaded]:invisible',
        className
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarFallback, AvatarImage };
