import {Slider as SliderPrimitive} from '@base-ui/react/slider';
import {cn} from '../lib/utils.ts';

// One slider (FORGE-FRAMEWORK §3.6). The filled part of the track is amber: it shows where the value
// currently sits. The thumb keeps its own focus ring, and the arrow keys move it.

interface SliderProps extends SliderPrimitive.Root.Props {
    /** Accessible name per thumb: one entry per value (a number value means one thumb). */
    thumbLabels: string[];
}

function Slider({className, value, defaultValue, min = 0, max = 100, thumbLabels, ...props}: SliderProps) {
    const thumbCount = Array.isArray(value) ? value.length : Array.isArray(defaultValue) ? defaultValue.length : 1;
    return (
        <SliderPrimitive.Root
            data-slot="slider"
            className={cn('data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full', className)}
            value={value}
            defaultValue={defaultValue}
            min={min}
            max={max}
            thumbAlignment="edge"
            {...props}
        >
            <SliderPrimitive.Control
                data-slot="slider-control"
                className="relative flex w-full touch-none items-center select-none data-disabled:opacity-45 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-40 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col"
            >
                <SliderPrimitive.Track
                    data-slot="slider-track"
                    className="relative grow overflow-hidden rounded-full bg-line-strong select-none data-[orientation=horizontal]:h-1 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1"
                >
                    <SliderPrimitive.Indicator
                        data-slot="slider-range"
                        className="bg-accent select-none data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full"
                    />
                </SliderPrimitive.Track>
                {Array.from({length: thumbCount}, (_, index) => (
                    <SliderPrimitive.Thumb
                        key={index}
                        data-slot="slider-thumb"
                        aria-label={thumbLabels[index]}
                        className="relative block size-3.5 shrink-0 rounded-full border-2 border-accent bg-raised shadow-e1 outline-none select-none after:absolute after:-inset-2 pointer-coarse:after:-inset-3 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent data-disabled:pointer-events-none"
                    />
                ))}
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}

export {Slider};
