import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Slot } from '@radix-ui/react-slot';
import * as React from 'react';

import { cn } from '../lib/utils';

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
  className,
  align = 'center',
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-72 origin-(--radix-popover-content-transform-origin) rounded-md border p-4 shadow-md outline-hidden',
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

type TLazyPopoverProps = Omit<
  React.ComponentProps<typeof PopoverContent>,
  'children' | 'content'
> & {
  // the trigger: one element, clicked to open and to close
  children: React.ReactElement;
  // what the popover shows: not rendered before it is first opened
  content: React.ReactNode;
};

// A popover for triggers that come by the hundred and are rarely clicked
// (the profile card behind every avatar, mention and member row).
//
// A Popover root around each of them is a dozen components rendered twice
// on mount (the popper positions itself from a ref it puts in state), and
// again each time the row re-renders. Here the trigger is only the child,
// through a Slot that adds the click handler; the popover mounts next to
// it on the first click and is anchored to the same element. The child
// keeps its place in the tree, so opening never remounts it.
function LazyPopover({ children, content, ...props }: TLazyPopoverProps) {
  const triggerRef = React.useRef<HTMLElement>(null);
  const [open, setOpen] = React.useState(false);
  // stays mounted after the first open, so closing animates out
  const [mounted, setMounted] = React.useState(false);

  return (
    <>
      <Slot
        ref={triggerRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-state={open ? 'open' : 'closed'}
        onClick={(event: React.MouseEvent) => {
          // a click the child handled itself is not one on the trigger
          if (event.defaultPrevented) return;

          setMounted(true);
          setOpen(!open);
        }}
      >
        {children}
      </Slot>
      {mounted && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverAnchor virtualRef={triggerRef} />
          <PopoverContent
            // With no Radix trigger the popover does not know its own: a
            // press on it is left to the click handler above (which
            // closes), and focus is handed back to it on close.
            onInteractOutside={(event) => {
              const target = event.target;

              if (
                target instanceof Node &&
                triggerRef.current?.contains(target)
              ) {
                event.preventDefault();
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
            {...props}
          >
            {content}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}

export { LazyPopover, Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
