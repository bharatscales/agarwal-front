import {
  Home,
  Building2,
  User2,
  LucidePower,
  UserCheck,
  Sun,
  Moon,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  X,
  PersonStanding,
  Factory,
  Box,
  BarChart3,
  BookOpen,
  RotateCcw,
} from "lucide-react";
import { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getItemsByGroupForMenu, type MenuItem as ItemMenuItem } from "@/lib/item-api";
import api from "@/lib/axios";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import logo from "../assets/logo.svg";

interface MenuItem {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  path: string;
  adminOnly?: boolean;
}

const items: MenuItem[] = [
  {
    title: "Home",
    icon: Home,
    path: "/home",
  },
];

const manufacturingItems: MenuItem[] = [
  {
    title: "Stock Entry",
    icon: Box,
    path: "/manufacturing/stock-entry",
  },
  {
    title: "Order Book",
    icon: BookOpen,
    path: "/manufacturing/order-book",
    adminOnly: true,
  },
  {
    title: "Work Order",
    icon: Factory,
    path: "/manufacturing/work-order",
  },
  {
    title: "Job Card",
    icon: PersonStanding,
    path: "/manufacturing/job-card",
  },
];

// Rm Film Stock is rendered as expandable with sub-items from item table (item group: rm film)




const masterItems: MenuItem[] = [
  {
    title: "Users",
    icon: UserCheck,
    path: "/users",
  },
  {
    title: "Item",
    icon: Building2,
    path: "/masters/item",
  },
  {
    title: "Party",
    icon: Building2,
    path: "/masters/party",
  },
  {
    title: "Templates",
    icon: Building2,
    path: "/masters/template",
  },
  {
    title: "Machine",
    icon: Building2,
    path: "/masters/machine",
  },
  {
    title: "Operator",
    icon: Building2,
    path: "/masters/operator",
  },
];


const RESET_CONFIRMATION = "delete all";

const RM_FILM_GROUP = "rm film";
const RM_INK_GROUP = "ink";
const RM_ADHESIVE_GROUP = "adhesive";
const RM_CHEMICAL_GROUP = "chemical";

export function AppSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, logout, isLoading: authLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { setOpenMobile, state, toggleSidebar } = useSidebar();
  const currentUser = user
    ? {
        username: user.username,
        role: user.role ?? "user",
        department: user.department,
      }
    : null;

  const [isMastersOpen, setIsMastersOpen] = useState(false);
  const [isPartyOpen, setIsPartyOpen] = useState(false);
  const [isReportsOpen, setIsReportsOpen] = useState(false);
  const [isRmReportsOpen, setIsRmReportsOpen] = useState(false);
  const [isWipReportsOpen, setIsWipReportsOpen] = useState(false);
  const [isProductionReportsOpen, setIsProductionReportsOpen] = useState(false);
  const [isRmRollsStockOpen, setIsRmRollsStockOpen] = useState(false);
  const [isRmInkStockOpen, setIsRmInkStockOpen] = useState(false);
  const [isRmAdhesiveStockOpen, setIsRmAdhesiveStockOpen] = useState(false);
  const [isRmChemicalStockOpen, setIsRmChemicalStockOpen] = useState(false);
  const [rmFilmMenuItems, setRmFilmMenuItems] = useState<ItemMenuItem[]>([]);
  const [rmInkMenuItems, setRmInkMenuItems] = useState<ItemMenuItem[]>([]);
  const [rmAdhesiveMenuItems, setRmAdhesiveMenuItems] = useState<ItemMenuItem[]>([]);
  const [rmChemicalMenuItems, setRmChemicalMenuItems] = useState<ItemMenuItem[]>([]);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const isLoading = authLoading;

  const openResetDialog = () => {
    setResetConfirmText("");
    setResetError(null);
    setResetSuccess(null);
    setResetOpen(true);
  };

  const handleResetOpenChange = (open: boolean) => {
    if (resetting) return;
    if (!open && resetSuccess) {
      window.location.reload();
      return;
    }
    setResetOpen(open);
  };

  const runMaterialReset = async () => {
    if (resetConfirmText !== RESET_CONFIRMATION || resetting) return;
    setResetting(true);
    setResetError(null);
    try {
      const response = await api.post<{ backup_file: string }>(
        "/maintenance/reset-material-data",
        { confirmation: RESET_CONFIRMATION },
        { timeout: 600000 }
      );
      setResetSuccess(response.data.backup_file);
    } catch (error: unknown) {
      let message = "Reset failed. Data was not changed.";
      if (axios.isAxiosError(error)) {
        const detail = error.response?.data?.detail;
        if (typeof detail === "string" && detail.trim()) {
          message = detail;
        }
      }
      setResetError(message);
    } finally {
      setResetting(false);
    }
  };

  const handleNavigation = (path: string) => {
    navigate(path);
  };

  const isActive = (path: string) => {
    if (location.pathname === path) return true
    if (path !== "/home" && location.pathname.startsWith(`${path}/`)) return true
    return false
  }

  // Stock department user: can access Item/Party masters, Stock Entry, and all stock reports only; no Work Order / Job Card
  const isStockUser =
    currentUser?.role === "user" &&
    (currentUser?.department?.toLowerCase() === "stock" || currentUser?.department === "Stock");

  // Printing department user: hide Stock Entry and RM stock reports
  const isPrintingUser =
    currentUser?.role === "user" &&
    (currentUser?.department?.toLowerCase() === "printing" || currentUser?.department === "Printing");

  // Floor department user: Work Order only (no Stock Entry / Job Card / Reports)
  const isFloorUser =
    currentUser?.role === "user" &&
    (currentUser?.department?.toLowerCase() === "floor" || currentUser?.department === "Floor");

  // Inspection department user: only Job Card and Work Order; no Home, Stock Entry, or Reports
  const isInspectUser =
    currentUser?.role === "user" &&
    (currentUser?.department?.toLowerCase() === "inspection" || currentUser?.department === "Inspection");

  const toggleMasters = () => {
    setIsMastersOpen(!isMastersOpen);
  };

  const toggleReports = () => {
    setIsReportsOpen(!isReportsOpen);
  };

  const toggleRmReports = () => {
    setIsRmReportsOpen(!isRmReportsOpen);
  };

  const toggleWipReports = () => {
    setIsWipReportsOpen(!isWipReportsOpen);
  };

  const toggleProductionReports = () => {
    setIsProductionReportsOpen(!isProductionReportsOpen);
  };

  const toggleRmRollsStock = () => {
    setIsRmRollsStockOpen(!isRmRollsStockOpen);
  };

  const toggleRmInkStock = () => {
    setIsRmInkStockOpen(!isRmInkStockOpen);
  };

  const toggleRmAdhesiveStock = () => {
    setIsRmAdhesiveStockOpen(!isRmAdhesiveStockOpen);
  };

  const toggleRmChemicalStock = () => {
    setIsRmChemicalStockOpen(!isRmChemicalStockOpen);
  };

  useEffect(() => {
    if (state === "collapsed") {
      setIsMastersOpen(false);
      setIsReportsOpen(false);
      setIsRmReportsOpen(false);
      setIsWipReportsOpen(false);
      setIsProductionReportsOpen(false);
      setIsRmRollsStockOpen(false);
      setIsRmInkStockOpen(false);
      setIsRmAdhesiveStockOpen(false);
      setIsRmChemicalStockOpen(false);
      setIsPartyOpen(false);
    }
  }, [state]);

  useEffect(() => {
    if (location.pathname.startsWith("/masters/") && location.pathname !== "/masters/enum") {
      setIsMastersOpen(true);
    }
    if (location.pathname.startsWith("/masters/party")) {
      setIsPartyOpen(true);
    }
  }, [location.pathname]);

  // Auto-expand Reports when on a report subpage
  useEffect(() => {
    if (location.pathname.startsWith("/manufacturing/reports/")) {
      setIsReportsOpen(true);
      if (
        location.pathname.includes("/wip-") ||
        location.pathname.endsWith("/wip-all")
      ) {
        setIsWipReportsOpen(true);
      }
      if (location.pathname.includes("/production-")) {
        setIsProductionReportsOpen(true);
      }
      if (
        !location.pathname.includes("/wip-") &&
        !location.pathname.includes("/production-")
      ) {
        setIsRmReportsOpen(true);
      }
    }
  }, [location.pathname]);

  // Auto-expand Rm Film Stock when on stock report page
  useEffect(() => {
    if (location.pathname === "/manufacturing/reports/stock") {
      setIsRmRollsStockOpen(true);
    }
  }, [location.pathname]);

  // Auto-expand Rm Ink Stock when on ink stock report page
  useEffect(() => {
    if (location.pathname === "/manufacturing/reports/ink-stock") {
      setIsRmInkStockOpen(true);
    }
  }, [location.pathname]);

  // Auto-expand Rm Adhesive Stock when on adhesive stock report page
  useEffect(() => {
    if (location.pathname === "/manufacturing/reports/adhesive-stock") {
      setIsRmAdhesiveStockOpen(true);
    }
  }, [location.pathname]);

  // Auto-expand Rm Chemical Stock when on chemical stock report page
  useEffect(() => {
    if (location.pathname === "/manufacturing/reports/chemical-stock") {
      setIsRmChemicalStockOpen(true);
    }
  }, [location.pathname]);

  // Fetch RM film items for Rm Film Stock sub-menu
  useEffect(() => {
    const fetchRmFilmItems = async () => {
      try {
        const items = await getItemsByGroupForMenu(RM_FILM_GROUP);
        setRmFilmMenuItems(items);
      } catch (err) {
        console.error("Failed to load item codes for Rm Film Stock menu:", err);
        setRmFilmMenuItems([]);
      }
    };
    if (isReportsOpen) {
      fetchRmFilmItems();
    }
  }, [isReportsOpen]);

  // Fetch RM ink items for Rm Ink Stock sub-menu
  useEffect(() => {
    const fetchRmInkItems = async () => {
      try {
        const items = await getItemsByGroupForMenu(RM_INK_GROUP);
        setRmInkMenuItems(items);
      } catch (err) {
        console.error("Failed to load item codes for Rm Ink Stock menu:", err);
        setRmInkMenuItems([]);
      }
    };
    if (isReportsOpen) {
      fetchRmInkItems();
    }
  }, [isReportsOpen]);

  // Fetch RM adhesive items for Rm Adhesive Stock sub-menu
  useEffect(() => {
    const fetchRmAdhesiveItems = async () => {
      try {
        const items = await getItemsByGroupForMenu(RM_ADHESIVE_GROUP);
        setRmAdhesiveMenuItems(items);
      } catch (err) {
        console.error("Failed to load item codes for Rm Adhesive Stock menu:", err);
        setRmAdhesiveMenuItems([]);
      }
    };
    if (isReportsOpen) {
      fetchRmAdhesiveItems();
    }
  }, [isReportsOpen]);

  // Fetch RM chemical items for Rm Chemical Stock sub-menu
  useEffect(() => {
    const fetchRmChemicalItems = async () => {
      try {
        const items = await getItemsByGroupForMenu(RM_CHEMICAL_GROUP);
        setRmChemicalMenuItems(items);
      } catch (err) {
        console.error("Failed to load item codes for Rm Chemical Stock menu:", err);
        setRmChemicalMenuItems([]);
      }
    };
    if (isReportsOpen) {
      fetchRmChemicalItems();
    }
  }, [isReportsOpen]);

  // Show loading state while determining user role
  if (isLoading) {
    return (
      <Sidebar
        collapsible="icon"
        className="border-r border-gray-200 dark:border-gray-800"
      >
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild className="min-h-15">
                <a>
                  <img
                    src={logo}
                    alt="Production ERP Logo"
                    className="h-8 w-8"
                  />
                  <div>
                    <h1 className="text-sm font-bold text-gray-900 dark:text-white">
                      PRODUCTION ERP
                    </h1>
                  </div>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          
          {/* Close button for mobile devices */}
          <div className="md:hidden absolute top-4 right-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setOpenMobile(false)}
              className="h-8 w-8 p-0 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </SidebarHeader>
        <div className="flex items-center justify-center p-4">
          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-900 dark:border-white"></div>
        </div>
      </Sidebar>
    );
  }

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-gray-200 dark:border-gray-800"
    >
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="min-h-15">
              <a>
                <img
                  src={logo}
                  alt="Production ERP Logo"
                  className="h-8 w-8"
                />
                <div>
                  <h1 className="text-sm font-bold text-gray-900 dark:text-white">
                    PRODUCTION ERP
                  </h1>
                </div>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        
        {/* Close button for mobile devices */}
        <div className="md:hidden absolute top-4 right-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setOpenMobile(false)}
            className="h-8 w-8 p-0 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Application</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {/* Filter items based on user role - hide admin-only items for non-admin users */}
              {/* Inspection department: no Home (main screen is Work Order) */}
              {items
                .filter(item => {
                  if (isInspectUser && item.path === "/home") return false;
                  // Hide admin-only items for non-admin users
                  if (item.adminOnly && currentUser?.role !== 'admin' && currentUser?.role !== 'superuser') {
                    return false;
                  }
                  return true;
                })
                .map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    isActive={isActive(item.path)}
                    onClick={() => handleNavigation(item.path)}
                  >
                    {item.path === "/home" && <Home className="mr-2 h-4 w-4" />}
                    <span>{item.title}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Separator */}
        <div className="px-4 py-2">
          <div className="h-px bg-gray-200 dark:bg-gray-700"></div>
        </div>

        <SidebarGroup>
          <SidebarGroupLabel>Manufacturing</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {manufacturingItems
                .filter((item) => {
                  if (item.adminOnly) {
                    return currentUser?.role === "admin" || currentUser?.role === "superuser";
                  }
                  // Stock user: only Stock Entry; hide Work Order and Job Card
                  if (isStockUser) {
                    return item.title === "Stock Entry";
                  }
                  // Floor user: only Work Order
                  if (isFloorUser) {
                    return item.title === "Work Order";
                  }
                  // Printing user: hide Stock Entry
                  if (isPrintingUser && item.title === "Stock Entry") {
                    return false;
                  }
                  // Inspection user: only Work Order and Job Card
                  if (isInspectUser) {
                    return item.title === "Work Order" || item.title === "Job Card";
                  }
                  return true;
                })
                .map((item) => (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  isActive={isActive(item.path)}
                  onClick={() => handleNavigation(item.path)}
                >
                  <item.icon />
                  <span>{item.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              ))}
              {!isPrintingUser && !isInspectUser && !isFloorUser && (
              <>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={toggleReports}
                  className="w-full justify-between"
                >
                  <div className="flex items-center">
                    <BarChart3 className="h-4 w-4 mr-2" />
                    <span>Reports</span>
                  </div>
                  {isReportsOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
              {isReportsOpen && (
                <div className="ml-4 space-y-1">
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={toggleRmReports}
                      className="w-full justify-between pl-6"
                    >
                      <div className="flex items-center">
                        <BarChart3 className="h-4 w-4 mr-2" />
                        <span>RM Reports</span>
                      </div>
                      {isRmReportsOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {isRmReportsOpen && (
                    <div className="ml-2 space-y-1">
                      {!isPrintingUser && (
                        <>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          onClick={toggleRmRollsStock}
                          className="w-full justify-between pl-8"
                        >
                          <span>Rm Film Stock</span>
                          {isRmRollsStockOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {isRmRollsStockOpen && (
                        <div className="ml-4 space-y-1">
                          <SidebarMenuItem key="stock-all">
                            <SidebarMenuButton
                              isActive={
                                location.pathname === "/manufacturing/reports/stock" &&
                                !searchParams.get("itemCode")
                              }
                              onClick={() => handleNavigation("/manufacturing/reports/stock")}
                              className="w-full pl-10"
                            >
                              <span>All</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                          {rmFilmMenuItems.map((item) => {
                            const itemPath = `/manufacturing/reports/stock?itemCode=${encodeURIComponent(item.item_code)}`;
                            const isItemActive =
                              location.pathname === "/manufacturing/reports/stock" &&
                              searchParams.get("itemCode") === item.item_code;
                            return (
                              <SidebarMenuItem key={item.id}>
                                <SidebarMenuButton
                                  isActive={isItemActive}
                                  onClick={() => handleNavigation(itemPath)}
                                  className="w-full pl-10"
                                >
                                  <span>{item.item_code}</span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </div>
                      )}
                        </>
                      )}
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/rm-balance"}
                          onClick={() => handleNavigation("/manufacturing/reports/rm-balance")}
                          className="w-full pl-8"
                        >
                          <span>RM Balance</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/roll-issues"}
                          onClick={() => handleNavigation("/manufacturing/reports/roll-issues")}
                          className="w-full pl-8"
                        >
                          <span>Rm Film Issued</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarSeparator className="my-2" />
                      {!isPrintingUser && (
                        <>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          onClick={toggleRmInkStock}
                          className="w-full justify-between pl-8"
                        >
                          <span>Rm Ink Stock</span>
                          {isRmInkStockOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {isRmInkStockOpen && (
                        <div className="ml-4 space-y-1">
                          <SidebarMenuItem key="ink-stock-all">
                            <SidebarMenuButton
                              isActive={
                                location.pathname === "/manufacturing/reports/ink-stock" &&
                                !searchParams.get("itemCode")
                              }
                              onClick={() => handleNavigation("/manufacturing/reports/ink-stock")}
                              className="w-full pl-10"
                            >
                              <span>All</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                          {rmInkMenuItems.map((item) => {
                            const itemPath = `/manufacturing/reports/ink-stock?itemCode=${encodeURIComponent(item.item_code)}`;
                            const isItemActive =
                              location.pathname === "/manufacturing/reports/ink-stock" &&
                              searchParams.get("itemCode") === item.item_code;
                            return (
                              <SidebarMenuItem key={item.id}>
                                <SidebarMenuButton
                                  isActive={isItemActive}
                                  onClick={() => handleNavigation(itemPath)}
                                  className="w-full pl-10"
                                >
                                  <span>{item.item_code}</span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </div>
                      )}
                        </>
                      )}
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/ink-issues"}
                          onClick={() => handleNavigation("/manufacturing/reports/ink-issues")}
                          className="w-full pl-8"
                        >
                          <span>Rm Ink Issued</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarSeparator className="my-2" />
                      {!isPrintingUser && (
                        <>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          onClick={toggleRmAdhesiveStock}
                          className="w-full justify-between pl-8"
                        >
                          <span>Rm Adhesive Stock</span>
                          {isRmAdhesiveStockOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {isRmAdhesiveStockOpen && (
                        <div className="ml-4 space-y-1">
                          <SidebarMenuItem key="adhesive-stock-all">
                            <SidebarMenuButton
                              isActive={
                                location.pathname === "/manufacturing/reports/adhesive-stock" &&
                                !searchParams.get("itemCode")
                              }
                              onClick={() => handleNavigation("/manufacturing/reports/adhesive-stock")}
                              className="w-full pl-10"
                            >
                              <span>All</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                          {rmAdhesiveMenuItems.map((item) => {
                            const itemPath = `/manufacturing/reports/adhesive-stock?itemCode=${encodeURIComponent(item.item_code)}`;
                            const isItemActive =
                              location.pathname === "/manufacturing/reports/adhesive-stock" &&
                              searchParams.get("itemCode") === item.item_code;
                            return (
                              <SidebarMenuItem key={item.id}>
                                <SidebarMenuButton
                                  isActive={isItemActive}
                                  onClick={() => handleNavigation(itemPath)}
                                  className="w-full pl-10"
                                >
                                  <span>{item.item_code}</span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </div>
                      )}
                        </>
                      )}
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/adhesive-issues"}
                          onClick={() => handleNavigation("/manufacturing/reports/adhesive-issues")}
                          className="w-full pl-8"
                        >
                          <span>Rm Adhesive Issued</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarSeparator className="my-2" />
                      {!isPrintingUser && (
                        <>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          onClick={toggleRmChemicalStock}
                          className="w-full justify-between pl-8"
                        >
                          <span>Rm Chemical Stock</span>
                          {isRmChemicalStockOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {isRmChemicalStockOpen && (
                        <div className="ml-4 space-y-1">
                          <SidebarMenuItem key="chemical-stock-all">
                            <SidebarMenuButton
                              isActive={
                                location.pathname === "/manufacturing/reports/chemical-stock" &&
                                !searchParams.get("itemCode")
                              }
                              onClick={() => handleNavigation("/manufacturing/reports/chemical-stock")}
                              className="w-full pl-10"
                            >
                              <span>All</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                          {rmChemicalMenuItems.map((item) => {
                            const itemPath = `/manufacturing/reports/chemical-stock?itemCode=${encodeURIComponent(item.item_code)}`;
                            const isItemActive =
                              location.pathname === "/manufacturing/reports/chemical-stock" &&
                              searchParams.get("itemCode") === item.item_code;
                            return (
                              <SidebarMenuItem key={item.id}>
                                <SidebarMenuButton
                                  isActive={isItemActive}
                                  onClick={() => handleNavigation(itemPath)}
                                  className="w-full pl-10"
                                >
                                  <span>{item.item_code}</span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </div>
                      )}
                        </>
                      )}
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/chemical-issues"}
                          onClick={() => handleNavigation("/manufacturing/reports/chemical-issues")}
                          className="w-full pl-8"
                        >
                          <span>Rm Chemical Issued</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </div>
                  )}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={toggleWipReports}
                      className="w-full justify-between pl-6"
                    >
                      <div className="flex items-center">
                        <BarChart3 className="h-4 w-4 mr-2" />
                        <span>WIP Reports</span>
                      </div>
                      {isWipReportsOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {isWipReportsOpen && (
                    <div className="ml-2 space-y-1">
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-all"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-all")}
                          className="w-full pl-8"
                        >
                          <span>ALL</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-printing"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-printing")}
                          className="w-full pl-8"
                        >
                          <span>WIP Printing</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-inspection"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-inspection")}
                          className="w-full pl-8"
                        >
                          <span>WIP Inspection</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-ecl"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-ecl")}
                          className="w-full pl-8"
                        >
                          <span>WIP ECL</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-lamination"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-lamination")}
                          className="w-full pl-8"
                        >
                          <span>WIP Lamination</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/wip-stock"}
                          onClick={() => handleNavigation("/manufacturing/reports/wip-stock")}
                          className="w-full pl-8"
                        >
                          <span>WIP STOCK</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </div>
                  )}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      onClick={toggleProductionReports}
                      className="w-full justify-between pl-6"
                    >
                      <div className="flex items-center">
                        <BarChart3 className="h-4 w-4 mr-2" />
                        <span>Production Report</span>
                      </div>
                      {isProductionReportsOpen ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {isProductionReportsOpen && (
                    <div className="ml-2 space-y-1">
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/production-printing"}
                          onClick={() => handleNavigation("/manufacturing/reports/production-printing")}
                          className="w-full pl-8"
                        >
                          <span>Printing</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/production-inspection"}
                          onClick={() => handleNavigation("/manufacturing/reports/production-inspection")}
                          className="w-full pl-8"
                        >
                          <span>Inspection</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/production-ecl"}
                          onClick={() => handleNavigation("/manufacturing/reports/production-ecl")}
                          className="w-full pl-8"
                        >
                          <span>ECL</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/production-lamination"}
                          onClick={() => handleNavigation("/manufacturing/reports/production-lamination")}
                          className="w-full pl-8"
                        >
                          <span>Lamination</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={location.pathname === "/manufacturing/reports/production-slitting"}
                          onClick={() => handleNavigation("/manufacturing/reports/production-slitting")}
                          className="w-full pl-8"
                        >
                          <span>Slitting</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    </div>
                  )}
                </div>
              )}
              </>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Separator */}
        <div className="px-4 py-2">
          <div className="h-px bg-gray-200 dark:bg-gray-700"></div>
        </div>
        {/* Masters Section - Admin/superuser: full list; Stock user: Item and Party only */}
        {(currentUser?.role === 'admin' || currentUser?.role === 'superuser' || isStockUser) && (
        <SidebarGroup>
          <SidebarGroupLabel>Masters</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={toggleMasters}
                  className="w-full justify-between"
                >
                  <div className="flex items-center">
                    <Building2 className="h-4 w-4 mr-2" />
                    <span>Masters</span>
                  </div>
                  {isMastersOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
              
              {isMastersOpen && (
                <div className="ml-4 space-y-1">
                  {masterItems
                    .filter(item => {
                      // Stock user: only Item and Party master
                      if (isStockUser) {
                        return item.title === 'Item' || item.title === 'Party';
                      }
                      // Hide Users and Templates for admin users - only show for superuser
                      if (currentUser?.role === 'admin' && (item.title === 'Users' || item.title === 'Templates')) {
                        return false;
                      }
                      // Hide Users for regular users
                      if (currentUser?.role === 'user' && item.title === 'Users') {
                        return false;
                      }
                      return true;
                    })
                    .map((item) => (
                    item.title === "Party" ? (
                    <div key={item.title}>
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          onClick={() => setIsPartyOpen((open) => !open)}
                          className="w-full justify-between pl-8"
                        >
                          <span>Party</span>
                          {isPartyOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                      {isPartyOpen && (
                        <>
                          <SidebarMenuItem>
                            <SidebarMenuButton
                              isActive={location.pathname === "/masters/party/supplier"}
                              onClick={() => handleNavigation("/masters/party/supplier")}
                              className="w-full pl-12"
                            >
                              <span>Supplier</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                          <SidebarMenuItem>
                            <SidebarMenuButton
                              isActive={location.pathname === "/masters/party/customer"}
                              onClick={() => handleNavigation("/masters/party/customer")}
                              className="w-full pl-12"
                            >
                              <span>Customer</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        </>
                      )}
                    </div>
                    ) : (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        isActive={isActive(item.path)}
                        onClick={() => handleNavigation(item.path)}
                        className="w-full pl-8"
                      >
                        <span>{item.title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    )
                  ))}
                </div>
              )}
              {!isStockUser && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={isActive("/masters/enum")}
                    onClick={() => handleNavigation("/masters/enum")}
                  >
                    <Building2 />
                    <span>Enum Master</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        )}


        {/* Scanner Management - Admin Only */}

      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={toggleSidebar}
              className={`w-full ${state === "collapsed" ? "justify-center" : ""}`}
            >
              <PanelLeftClose className="h-4 w-4" />
              {state !== "collapsed" && <span>Collapse</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton className="min-h-15">
                <User2 />
                <div>
                  <div>
                    <span>{currentUser?.username || "Loading..."}</span>
                  </div>
                  <div>
                    <span className="text-zinc-400 capitalize">
                      {currentUser?.role || "Loading..."}
                    </span>
                  </div>
                </div>
            </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start">
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    toggleTheme();
                  }}
                >
                  {theme === "dark" ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                  <span>
                    Switch to {theme === "dark" ? "light" : "dark"} mode
                  </span>
                </DropdownMenuItem>
                {currentUser?.role === "superuser" && (
                  <DropdownMenuItem
                    onSelect={() => {
                      openResetDialog();
                    }}
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Reset: remove all material data</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={(event) => {
                    event.preventDefault();
                    logout();
                  }}
                >
                  <LucidePower className="h-4 w-4" />
                  <span>Logout</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <Dialog open={resetOpen} onOpenChange={handleResetOpenChange}>
        <DialogContent
          onPointerDownOutside={(event) => {
            if (resetting) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (resetting) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Reset: remove all material data</DialogTitle>
            <DialogDescription>
              This removes stock, orders, work orders, job cards, dispatch, and print history.
              Masters stay, including items, parties, machines, operators, users, and templates.
              Document series and ID numbers for the removed data start again from 1.
              A database backup is taken before anything is deleted.
            </DialogDescription>
          </DialogHeader>
          {resetSuccess ? (
            <p className="text-sm">
              Material data has been removed. Backup saved as {resetSuccess}.
            </p>
          ) : (
            <div className="space-y-2">
              <label className="text-sm" htmlFor="reset-confirm">
                Type delete all to confirm
              </label>
              <Input
                id="reset-confirm"
                value={resetConfirmText}
                onChange={(event) => setResetConfirmText(event.target.value)}
                autoComplete="off"
                disabled={resetting}
              />
              {resetError && (
                <p className="text-sm text-destructive">{resetError}</p>
              )}
            </div>
          )}
          <DialogFooter>
            {resetSuccess ? (
              <Button type="button" onClick={() => window.location.reload()}>
                Reload
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={resetting}
                  onClick={() => handleResetOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={resetting || resetConfirmText !== RESET_CONFIRMATION}
                  onClick={() => {
                    void runMaterialReset();
                  }}
                >
                  {resetting ? "Removing…" : "Remove all material data"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
