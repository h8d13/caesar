import { DmIncomingCall } from '@/components/dm-incoming-call';
import { E2eeKeyRegister } from '@/components/e2ee-key-register';
import { LeftSidebar } from '@/components/left-sidebar';
import { MediaProvider } from '@/components/media-provider';
import { ModViewSheet } from '@/components/mod-view-sheet';
import { Protect } from '@/components/protect';
import { RightSidebar } from '@/components/right-sidebar';
import { StoryViewer } from '@/components/story-viewer';
import { TempRoomLinkJoin } from '@/components/temp-room-link-join';
import { TopBar } from '@/components/top-bar';
import { setDmsOpen } from '@/features/app/actions';
import { useDmsOpen, useSelectedDmChannelId } from '@/features/app/hooks';
import { setSelectedChannelId } from '@/features/server/channels/actions';
import { useCan, usePublicServerSettings } from '@/features/server/hooks';
import {
    getLocalStorageItemBool,
    LocalStorageKey,
    setLocalStorageItemBool
} from '@/helpers/storage';
import { useBirthdayToasts } from '@/hooks/use-birthday-toasts';
import { useIsLgUp, useIsMdUp } from '@/hooks/use-breakpoint';
import { useSwipeGestures } from '@/hooks/use-swipe-gestures';
import { syncPushSubscription } from '@/lib/push';
import { cn } from '@/lib/utils';
import { Permission } from '@caesar/shared';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ContentWrapper } from './content-wrapper';
import { PreventBrowser } from './prevent-browser';

const ServerView = memo(() => {
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isMobileUsersOpen, setIsMobileUsersOpen] = useState(false);
    const [isDesktopLeftSidebarOpen, setIsDesktopLeftSidebarOpen] = useState(
        getLocalStorageItemBool(LocalStorageKey.LEFT_SIDEBAR_STATE, true)
    );
    const [isDesktopRightSidebarOpen, setIsDesktopRightSidebarOpen] = useState(
        getLocalStorageItemBool(LocalStorageKey.RIGHT_SIDEBAR_STATE, true)
    );
    const dmsOpen = useDmsOpen();
    const selectedDmChannelId = useSelectedDmChannelId();
    const publicSettings = usePublicServerSettings();
    const can = useCan();
    const canUseDms = can(Permission.USE_DMS);
    const previousServerChannelIdRef = useRef<number | undefined>(undefined);
    const isMdUp = useIsMdUp();
    const isLgUp = useIsLgUp();

    useBirthdayToasts();

    const handleLeftSidebarToggle = useCallback(() => {
        // below md the channels sidebar only exists as the mobile overlay
        if (!isMdUp) {
            setIsMobileMenuOpen((prev) => !prev);
            return;
        }

        setIsDesktopLeftSidebarOpen((prev) => !prev);
        setLocalStorageItemBool(
            LocalStorageKey.LEFT_SIDEBAR_STATE,
            !isDesktopLeftSidebarOpen
        );
    }, [isMdUp, isDesktopLeftSidebarOpen]);

    const handleRightSidebarToggle = useCallback(() => {
        // below lg the members sidebar only exists as the
        // mobile overlay, so the top-bar button drives that instead.
        if (!isLgUp) {
            setIsMobileUsersOpen((prev) => !prev);
            return;
        }

        setIsDesktopRightSidebarOpen((prev) => !prev);
        setLocalStorageItemBool(
            LocalStorageKey.RIGHT_SIDEBAR_STATE,
            !isDesktopRightSidebarOpen
        );
    }, [isLgUp, isDesktopRightSidebarOpen]);

    const handleSwipeRight = useCallback(() => {
        if (isMobileMenuOpen || isMobileUsersOpen) {
            setIsMobileMenuOpen(false);
            setIsMobileUsersOpen(false);
            return;
        }

        setIsMobileMenuOpen(true);
    }, [isMobileMenuOpen, isMobileUsersOpen]);

    const handleSwipeLeft = useCallback(() => {
        if (isMobileMenuOpen || isMobileUsersOpen) {
            setIsMobileMenuOpen(false);
            setIsMobileUsersOpen(false);

            return;
        }

        setIsMobileUsersOpen(true);
    }, [isMobileMenuOpen, isMobileUsersOpen]);

    const swipeHandlers = useSwipeGestures({
        onSwipeRight: handleSwipeRight,
        onSwipeLeft: handleSwipeLeft
    });

    // push subscriptions rotate (browser refresh, permission changes);
    // re-mirror once the server hands us its VAPID key
    useEffect(() => {
        if (!publicSettings?.vapidPublicKey) return;

        syncPushSubscription().catch((e) =>
            console.error('push subscription sync failed', e)
        );
    }, [publicSettings?.vapidPublicKey]);

    useEffect(() => {
        const dmsBlocked =
            publicSettings?.directMessagesEnabled === false || !canUseDms;

        if (dmsBlocked && dmsOpen) {
            setDmsOpen(false);

            if (previousServerChannelIdRef.current) {
                setSelectedChannelId(previousServerChannelIdRef.current);
            }
        }
    }, [publicSettings?.directMessagesEnabled, canUseDms, dmsOpen]);

    return (
        <MediaProvider>
            <DmIncomingCall />
            <TempRoomLinkJoin />
            <E2eeKeyRegister />
            <div
                className="flex h-dvh flex-col bg-background text-foreground"
                {...swipeHandlers}
            >
                <TopBar
                    onToggleLeftSidebar={handleLeftSidebarToggle}
                    isLeftSidebarOpen={
                        isMdUp ? isDesktopLeftSidebarOpen : isMobileMenuOpen
                    }
                    onToggleRightSidebar={handleRightSidebarToggle}
                    isRightSidebarOpen={
                        isLgUp ? isDesktopRightSidebarOpen : isMobileUsersOpen
                    }
                />
                <div className="relative flex min-h-0 flex-1 overflow-hidden">
                    <PreventBrowser />

                    {isMobileMenuOpen && (
                        <div
                            className="md:hidden fixed inset-0 bg-black/50 z-30"
                            onClick={() => setIsMobileMenuOpen(false)}
                        />
                    )}

                    {isMobileUsersOpen && (
                        <div
                            className="lg:hidden fixed inset-0 md:top-8 bg-black/50 z-30"
                            onClick={() => setIsMobileUsersOpen(false)}
                        />
                    )}

                    <LeftSidebar
                        className={cn(
                            'md:relative md:flex fixed inset-0 left-0 h-full z-40 md:z-0',
                            isMobileMenuOpen
                                ? 'translate-x-0'
                                : '-translate-x-full md:translate-x-0'
                        )}
                        isOpen={isMobileMenuOpen || isDesktopLeftSidebarOpen}
                    />

                    <ContentWrapper
                        isDmMode={dmsOpen}
                        selectedDmChannelId={selectedDmChannelId}
                    />

                    <RightSidebar
                        className={cn(
                            'fixed top-0 bottom-0 right-0 h-full z-40',
                            // tablet band: overlay starts below the h-8 top
                            // bar instead of covering it (on mobile it covers
                            // the bar, lg+ is inline, both keep full height)
                            'md:top-8 md:h-auto lg:top-0 lg:h-full',
                            'lg:relative lg:z-0',
                            isMobileUsersOpen
                                ? 'translate-x-0 lg:translate-x-0'
                                : 'translate-x-full lg:translate-x-0'
                        )}
                        isOpen={isMobileUsersOpen || isDesktopRightSidebarOpen}
                    />

                    <Protect permission={Permission.MANAGE_USERS}>
                        <ModViewSheet />
                    </Protect>

                    <StoryViewer />
                </div>
            </div>
        </MediaProvider>
    );
});

export { ServerView };
