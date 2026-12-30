import { cn } from '@/lib/utils';
import { memo } from 'react';

type TCardControlsProps = {
    children?: React.ReactNode;
};

const CardControls = memo(({ children }: TCardControlsProps) => {
    return (
        <div
            className={cn(
                'absolute top-1.5 right-1.5 z-10 flex items-center gap-1',
                'opacity-0 group-hover:opacity-100 transition-opacity',
                // always shown on touch: a backdrop to read them over
                // video, padding for a finger-sized target
                'no-hover:opacity-100 no-hover:gap-0 no-hover:rounded-md no-hover:bg-black/50',
                'no-hover:[&_button]:p-2 no-hover:[&_button]:text-white'
            )}
        >
            {children}
        </div>
    );
});

export { CardControls };
