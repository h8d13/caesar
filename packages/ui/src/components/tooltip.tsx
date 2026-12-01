import * as PopperPrimitive from '@radix-ui/react-popper';
import { Slot } from '@radix-ui/react-slot';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import * as React from 'react';
import { createPortal } from 'react-dom';

import { cn } from '../lib/utils';

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  );
}

// needs the single TooltipProvider in main.tsx: one per tooltip multiplies
// provider state and re-runs the delayDuration default per instance
function TooltipRoot({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

const contentClassName =
  'bg-foreground text-background animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-fit origin-(--radix-tooltip-content-transform-origin) rounded-md px-3 py-1.5 text-xs text-balance';
const arrowClassName =
  'bg-foreground fill-foreground z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px]';

function TooltipContent({
  className,
  arrowClassName: customArrowClassName,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> & {
  // the arrow is filled separately: restyled content needs a matching one
  arrowClassName?: string;
}) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(contentClassName, className)}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow
          className={cn(arrowClassName, customArrowClassName)}
        />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

type TTooltipProps = {
  // the trigger: one element, which takes the handlers and the ref
  children: React.ReactElement;
  content: React.ReactNode;
};

// The wait before a hovered tooltip opens, skipped when another one closed
// a moment ago. The same values as the TooltipProvider in main.tsx, which
// this tooltip does not read (it only serves TooltipRoot).
const OPEN_DELAY_MS = 200;
const SKIP_DELAY_MS = 300;
const SIDE_OFFSET = 4;
let lastClosedAt = -Infinity;

type TTooltipBubbleProps = {
  id: string;
  triggerRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
};

// Mounted only while its tooltip is open.
function TooltipBubble({
  id,
  triggerRef,
  onClose,
  children
}: TTooltipBubbleProps) {
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    // the trigger moved away from under the bubble
    const onScroll = (event: Event) => {
      const trigger = triggerRef.current;

      if (
        trigger &&
        event.target instanceof Node &&
        event.target.contains(trigger)
      ) {
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { capture: true });

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, { capture: true });
      lastClosedAt = performance.now();
    };
  }, [onClose, triggerRef]);

  return (
    <PopperPrimitive.Root>
      <PopperPrimitive.Anchor virtualRef={triggerRef} />
      {createPortal(
        <PopperPrimitive.Content
          id={id}
          role="tooltip"
          data-slot="tooltip-content"
          side="top"
          sideOffset={SIDE_OFFSET}
          className={contentClassName}
          style={
            {
              '--radix-tooltip-content-transform-origin':
                'var(--radix-popper-transform-origin)'
            } as React.CSSProperties
          }
        >
          {children}
          <PopperPrimitive.Arrow className={arrowClassName} />
        </PopperPrimitive.Content>,
        document.body
      )}
    </PopperPrimitive.Root>
  );
}

// A label shown on hover or keyboard focus, which is what nearly every
// tooltip in the app is (TooltipRoot and friends remain for the others).
//
// Unlike a Radix tooltip it costs next to nothing until it opens: the
// trigger is rendered through a Slot and the bubble only exists while
// shown. A Radix root per trigger is a dozen components, each rendered
// twice on mount (the root and its popper both set state from a ref), and
// again whenever the parent re-renders: with two vote buttons under every
// message, most of what a channel rendered was closed tooltips.
//
// Same behaviour otherwise: opens after a short delay on hover (not on
// touch), at once on keyboard focus, closes on leave, press, blur, Escape
// and scroll. It does not animate out.
//
// memo: compiled callers pass cached JSX children, so unchanged tooltips
// skip re-rendering
const Tooltip = React.memo(function Tooltip({
  children,
  content
}: TTooltipProps) {
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const triggerRef = React.useRef<HTMLElement>(null);
  const openTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  // hover opens once per visit: a press closes the tooltip, and the next
  // pointer move over the same trigger must not bring it back
  const hoverHandled = React.useRef(false);
  const pressed = React.useRef(false);

  const show = React.useCallback((delayed: boolean) => {
    clearTimeout(openTimer.current);

    if (delayed && performance.now() - lastClosedAt > SKIP_DELAY_MS) {
      openTimer.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS);
    } else {
      setOpen(true);
    }
  }, []);

  const hide = React.useCallback(() => {
    clearTimeout(openTimer.current);
    setOpen(false);
  }, []);

  React.useEffect(() => () => clearTimeout(openTimer.current), []);

  return (
    <>
      <Slot
        ref={triggerRef}
        aria-describedby={open ? id : undefined}
        onPointerMove={(event: React.PointerEvent) => {
          if (event.pointerType === 'touch' || hoverHandled.current) return;

          hoverHandled.current = true;
          show(true);
        }}
        onPointerLeave={() => {
          hoverHandled.current = false;
          hide();
        }}
        onPointerDown={() => {
          pressed.current = true;
          document.addEventListener(
            'pointerup',
            () => {
              pressed.current = false;
            },
            { once: true }
          );
          hide();
        }}
        // focus from a press is not keyboard focus
        onFocus={() => {
          if (!pressed.current) show(false);
        }}
        onBlur={hide}
        onClick={hide}
      >
        {children}
      </Slot>
      {open && (
        <TooltipBubble id={id} triggerRef={triggerRef} onClose={hide}>
          {content}
        </TooltipBubble>
      )}
    </>
  );
});

export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger
};
