import {
    useCrashPhase,
    useCrashPhaseDuration,
    useCrashPhaseStartedAt
} from '@/features/server/crash/hooks';
import { useNow } from '@/hooks/use-now';
import { CrashPhase } from '@caesar/shared/games/crash';
import { memo } from 'react';

const CountdownTimer = memo(() => {
    const phase = useCrashPhase();
    const phaseStartedAt = useCrashPhaseStartedAt();
    const phaseDuration = useCrashPhaseDuration();
    const counting =
        !!phaseStartedAt && !!phaseDuration && phase !== CrashPhase.FLYING;
    // ticks only while there is a countdown to show: an idle table can
    // stay open for hours
    const now = useNow(100, counting);

    if (!phaseStartedAt || !phaseDuration || phase === CrashPhase.FLYING) {
        // betting with no countdown: no round yet, the first bet starts one
        return phase === CrashPhase.BETTING && phaseStartedAt ? (
            <div className="text-center text-sm text-muted-foreground">
                The round starts with the first bet
            </div>
        ) : (
            <div className="text-center text-sm invisible">&nbsp;</div>
        );
    }

    // clamped: `now` is as old as the last tick when counting resumes
    const remaining = Math.min(
        phaseDuration,
        Math.max(0, phaseDuration - (now - phaseStartedAt))
    );
    const seconds = (remaining / 1000).toFixed(1);
    const label =
        phase === CrashPhase.BETTING ? 'Round starts in' : 'Betting opens in';

    return (
        <div className="text-center text-sm text-muted-foreground">
            {label} <span className="tabular-nums font-medium">{seconds}s</span>
        </div>
    );
});

export { CountdownTimer };
