import { BellIcon, EarthIcon, InfoIcon, LibraryIcon, ListTodoIcon, PaperclipIcon, UserCircleIcon } from "lucide-react";
import { NavLink } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useNotifications } from "@/hooks/useUserQueries";
import { cn } from "@/lib/utils";
import { Routes } from "@/router";
import { UserNotification_Status } from "@/types/proto/api/v1/user_service_pb";
import { useTranslate } from "@/utils/i18n";
import MemosLogo from "./MemosLogo";
import SpaceSwitcher from "./SpaceSwitcher";
import UserMenu from "./UserMenu";

interface NavLinkItem {
  id: string;
  path: string;
  title: string;
  icon: React.ReactNode;
}

interface Props {
  collapsed?: boolean;
  mobileTabs?: boolean;
  className?: string;
}

const Navigation = (props: Props) => {
  const { collapsed, mobileTabs, className } = props;
  const t = useTranslate();
  const currentUser = useCurrentUser();
  const { data: notifications = [] } = useNotifications();

  const homeNavLink: NavLinkItem = {
    id: "header-memos",
    path: Routes.HOME,
    title: t("common.memos"),
    icon: <LibraryIcon className="w-6 h-auto shrink-0" />,
  };
  const exploreNavLink: NavLinkItem = {
    id: "header-explore",
    path: Routes.EXPLORE,
    title: t("common.explore"),
    icon: (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-auto shrink-0">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <path key={angle} transform={`rotate(${angle} 12 12)`} d="M2.63 7.25A10.5 10.5 0 0 1 7.3 2.61L11.94 7.25Z" />
        ))}
      </svg>
    ),
  };
  const aboutNavLink: NavLinkItem = {
    id: "header-about",
    path: Routes.ABOUT,
    title: t("common.about"),
    icon: <InfoIcon className="w-6 h-auto shrink-0" />,
  };
  const attachmentsNavLink: NavLinkItem = {
    id: "header-attachments",
    path: Routes.ATTACHMENTS,
    title: t("common.attachments"),
    icon: <PaperclipIcon className="w-6 h-auto shrink-0" />,
  };
  const unreadCount = notifications.filter((n) => n.status === UserNotification_Status.UNREAD).length;
  const inboxNavLink: NavLinkItem = {
    id: "header-inbox",
    path: Routes.INBOX,
    title: t("common.inbox"),
    icon: (
      <div className="relative">
        <BellIcon className="w-6 h-auto shrink-0" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 flex items-center justify-center bg-primary text-primary-foreground text-[10px] font-semibold rounded-full border-2 border-background">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </div>
    ),
  };
  const signInNavLink: NavLinkItem = {
    id: "header-auth",
    path: Routes.AUTH,
    title: t("common.sign-in"),
    icon: <UserCircleIcon className="w-6 h-auto shrink-0" />,
  };

  const primaryNavLinks: NavLinkItem[] = currentUser
    ? [
        homeNavLink,
        { id: "header-todos", path: "/todos", title: "待办", icon: <ListTodoIcon className="w-6 h-auto shrink-0" /> },
        { id: "header-footprints", path: Routes.FOOTPRINTS, title: "足迹", icon: <EarthIcon className="w-6 h-auto shrink-0" /> },
        exploreNavLink,
        attachmentsNavLink,
        inboxNavLink,
      ]
    : [exploreNavLink, aboutNavLink, signInNavLink];
  const inboxAriaLabel = unreadCount > 0 ? `${t("common.inbox")}, ${unreadCount} unread` : t("common.inbox");

  if (mobileTabs) {
    if (!currentUser) return null;
    return (
      <nav aria-label="笔记与待办" className={cn("flex items-center gap-1 rounded-xl bg-muted/60 p-1", className)}>
        {primaryNavLinks.slice(0, 2).map((item) => (
          <NavLink
            key={item.id}
            to={item.path}
            end={item.path === Routes.HOME}
            aria-label={item.title}
            title={item.title}
            className={({ isActive }) =>
              cn(
                "flex h-10 w-12 items-center justify-center rounded-lg transition-colors",
                isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )
            }
            viewTransition
          >
            {item.icon}
          </NavLink>
        ))}
      </nav>
    );
  }

  return (
    <header className={cn("w-full h-full overflow-auto flex flex-col justify-between items-start gap-4", className)}>
      <div className="w-full px-1 py-1 flex flex-col justify-start items-start space-y-2 overflow-auto overflow-x-hidden shrink">
        <div className="mb-3 flex w-full items-center justify-between gap-2">
          <NavLink className="min-w-0 cursor-default" to={currentUser ? Routes.HOME : Routes.EXPLORE}>
            <MemosLogo collapsed={collapsed} />
          </NavLink>
          {!collapsed && <SpaceSwitcher />}
        </div>
        <TooltipProvider>
          {primaryNavLinks.map((navLink) => (
            <NavLink
              className={({ isActive }) =>
                cn(
                  "px-2 py-2 rounded-2xl border flex flex-row items-center text-lg text-sidebar-foreground transition-colors",
                  collapsed ? "" : "w-full px-4",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground border-sidebar-accent-border drop-shadow"
                    : "border-transparent hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:border-sidebar-accent-border opacity-80",
                )
              }
              key={navLink.id}
              to={navLink.path}
              end={navLink.path === Routes.HOME}
              id={navLink.id}
              aria-label={navLink.id === "header-inbox" ? inboxAriaLabel : navLink.title}
              viewTransition
            >
              {props.collapsed ? (
                <Tooltip>
                  <TooltipTrigger render={<div />}>{navLink.icon}</TooltipTrigger>
                  <TooltipContent side="right">
                    <p>{navLink.title}</p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                navLink.icon
              )}
              {!props.collapsed && <span className="ml-3 truncate">{navLink.title}</span>}
            </NavLink>
          ))}
        </TooltipProvider>
      </div>
      {currentUser && (
        <div className={cn("w-full flex flex-col justify-end", props.collapsed ? "items-center" : "items-start pl-3")}>
          <UserMenu collapsed={collapsed} />
        </div>
      )}
    </header>
  );
};

export default Navigation;
