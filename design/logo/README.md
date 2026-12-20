# Mizu navbar logo history

The [compact AXIS mark](axis-compact.png) is the selected navbar design. Its four arms turn around a circular opening on hover. The footer still uses the original rounded M.

| Version | Mark size | Gap before Mizu |
| --- | --- | --- |
| [Original rounded M](original-mark-traced.svg) | 0.68em tall, automatic width | 0.42em |
| [First AXIS](axis-large.png) | 1em square | 0.42em |
| [Compact AXIS](axis-compact.png) | 0.82em square | 0.28em |

## Restore the larger AXIS

In [Hero.module.css](../../mizu-nextjs/components/Hero.module.css), set the width and height of `.axisMark` to `1em`. In [Hero.tsx](../../mizu-nextjs/components/Hero.tsx), set the gap on the inner `styles.slotSlide` wrapping `<AxisMark />` to `gap-[0.42em]`. Both sizes use the same 14° tilt and hover animation.

## Restore the original rounded M

Commit `9d618b9` contains the original navbar. The [standalone SVG](original-mark-traced.svg) preserves the path from [MizuMark](../../mizu-nextjs/components/icons.tsx).

In Hero.tsx, import `MizuMark` from `@/components/icons`, remove the local `AxisMark` function and use this in its place in the navbar.

```tsx
<MizuMark className="h-[0.68em] w-auto shrink-0 -translate-y-[0.04em]" />
```

Use the original 0.42em inner gap and keep only `styles.slotClip` on the outer span. Remove the AXIS styles from `.brandClip` through `@keyframes axisPivot` in Hero.module.css. Leave the other header changes intact.
