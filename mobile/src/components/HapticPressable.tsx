import { forwardRef } from 'react';
import { Pressable, type PressableProps, type View } from 'react-native';
import { haptics } from '../haptics';

// Pressable with a light tap on press-in. Used for every touchable in the
// app; pass haptic={false} where a stronger cue is played instead (or for
// backdrops), or a different kind via haptic="select".
type Props = PressableProps & { haptic?: false | keyof typeof haptics };

const HapticPressable = forwardRef<View, Props>(function HapticPressable({ haptic = 'tap', onPressIn, ...rest }, ref) {
  return (
    <Pressable
      ref={ref}
      onPressIn={(e) => {
        if (haptic) haptics[haptic]();
        onPressIn?.(e);
      }}
      {...rest}
    />
  );
});

export default HapticPressable;
