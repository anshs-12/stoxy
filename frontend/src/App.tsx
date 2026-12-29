import { useState, useCallback, useRef, lazy, Suspense, type RefObject } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthGate } from "./components/layout/AuthGate";
import { Header } from "./components/layout/Header";
import { Sidebar } from "./components/layout/Sidebar";
import { MarketTicker } from "./components/layout/MarketTicker";
import { Footer } from "./components/layout/Footer";
import { ReturnAfterLogin } from "./components/layout/ReturnAfterLogin";
import { PageBackground } from "./components/layout/AIInsight";
import CookieConsent from "./components/ui/CookieConsent";
import { getConsent } from "./lib/consent";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// GA4 is loaded on demand so it never sits in the initial bundle.
let gaInit: Promise<typeof import("react-ga4")["default"] | null> | null = null;

function loadGa() {
    if (!gaInit) {
        gaInit = import("react-ga4")
            .then(({ default: ReactGA }) => {
                ReactGA.initialize(import.meta.env.VITE_GA_MEASUREMENT_ID);
                return ReactGA;
            })
            .catch(() => null);
    }
    return gaInit;
}

// Lazy-load all pages for code-splitting
const Dashboard = lazy(() =>
    import("./components/pages/Dashboard").then((m) => ({
        default: m.Dashboard,
    })),
);
const StockDetails = lazy(() =>
    import("./components/pages/StockDetails").then((m) => ({
        default: m.StockDetails,
    })),
);
const NSEIndexDetail = lazy(() =>
    import("./components/pages/IndexDetail").then((m) => ({
        default: m.NSEIndexDetail,
    })),
);
const AllIndices = lazy(() =>
    import("./components/pages/AllIndices").then((m) => ({
        default: m.AllIndices,
    })),
);
const StockSearch = lazy(() =>
    import("./components/pages/StockSearch").then((m) => ({
        default: m.StockSearch,
    })),
);
const StockScreener = lazy(() =>
    import("./components/pages/StockScreener").then((m) => ({
        default: m.StockScreener,
    })),
);
const Watchlist = lazy(() =>
    import("./components/pages/Watchlist").then((m) => ({
        default: m.Watchlist,
    })),
);
const Portfolio = lazy(() =>
    import("./components/pages/Portfolio").then((m) => ({
        default: m.Portfolio,
    })),
);
const Login = lazy(() =>
    import("./components/pages/Login").then((m) => ({ default: m.Login })),
);
const Contact = lazy(() =>
    import("./components/pages/Contact").then((m) => ({ default: m.default })),
);
const LearnStockMarket = lazy(() =>
    import("./components/pages/LearnStockMarket").then((m) => ({ default: m.default })),
);
const MarketStatusPage = lazy(() =>
    import("./components/pages/MarketStatusPage").then((m) => ({ default: m.default })),
);
const HealthPage = lazy(() =>
    import("./components/pages/HealthPage").then((m) => ({ default: m.default })),
);
const PrivacyPolicy = lazy(() =>
    import("./components/pages/PrivacyPolicy").then((m) => ({ default: m.default })),
);
const TermsOfService = lazy(() =>
    import("./components/pages/TermsOfService").then((m) => ({ default: m.default })),
);

const PageLoader = () => (
    <div className="flex items-center justify-center h-64 text-muted">
        <div className="h-8 w-8 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
    </div>
);

// GA4 loads only after the user grants analytics consent (GDPR/ePrivacy).
function AnalyticsGate() {
    const [analytics, setAnalytics] = useState(() => getConsent()?.analytics ?? false);

    useEffect(() => {
        const apply = () => setAnalytics(getConsent()?.analytics ?? false);
        window.addEventListener("stoxy:consent-change", apply);
        return () => window.removeEventListener("stoxy:consent-change", apply);
    }, []);

    useEffect(() => {
        if (!analytics) return;
        let cancelled = false;
        loadGa().then((ReactGA) => {
            if (!ReactGA || cancelled) return;
            ReactGA.send({ hitType: "pageview", page: window.location.pathname });
        });
        return () => { cancelled = true; };
    }, [analytics]);

    return null;
}

function RouteTracker() {
    const location = useLocation();
    useEffect(() => {
        if (!getConsent()?.analytics) return;
        let cancelled = false;
        loadGa().then((ReactGA) => {
            if (!ReactGA || cancelled) return;
            ReactGA.send({ hitType: "pageview", page: location.pathname });
        });
        return () => { cancelled = true; };
    }, [location]);
    return null;
}

// New page starts at the top, not wherever the last page was scrolled to.
function ScrollReset({ pane }: { pane: RefObject<HTMLDivElement | null> }) {
    const { pathname } = useLocation();
    useEffect(() => {
        if (pane.current) pane.current.scrollTop = 0;
    }, [pathname, pane]);
    return null;
}

function App() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const closeSidebar = useCallback(() => setSidebarOpen(false), []);
    // Height of the scroll area, so the sticky sidebar can fill it exactly.
    const paneRef = useRef<HTMLDivElement>(null);
    const [paneH, setPaneH] = useState(0);
    useEffect(() => {
        const el = paneRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setPaneH(el.clientHeight));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // Desktop rail: remembered choice, otherwise collapsed on mid-size screens.
    const [collapsed, setCollapsed] = useState(() => {
        let saved: string | null = null;
        try { saved = localStorage.getItem("stoxy:sidebar-collapsed"); } catch { /* storage blocked */ }
        return saved !== null ? saved === "1" : window.innerWidth < 1280;
    });
    const toggleCollapsed = useCallback(() => {
        setCollapsed((c) => {
            try { localStorage.setItem("stoxy:sidebar-collapsed", c ? "0" : "1"); } catch { /* storage blocked */ }
            return !c;
        });
    }, []);

    return (
        <ThemeProvider>
                <AuthProvider>
                    <ToastProvider>
                        <BrowserRouter>
                                <RouteTracker />
                                <ScrollReset pane={paneRef} />
                                <ReturnAfterLogin />
                                <AnalyticsGate />
                                <PageBackground>
                                <div className="flex flex-col h-screen bg-base relative text-primary">
                                    <Header
                                        onMenuClick={() => setSidebarOpen(true)}
                                    />
                                    <MarketTicker />
                                    {/* One scroll area: sidebar + page side by side, then a full-width footer.
                                        The sidebar is sticky, so it stays put until the footer scrolls in. */}
                                    <div ref={paneRef} className="flex-1 overflow-y-auto relative" style={{ ['--pane-h' as string]: paneH ? `${paneH}px` : '100%' }}>
                                      <div className="flex">
                                        <Sidebar
                                            isOpen={sidebarOpen}
                                            onClose={closeSidebar}
                                            collapsed={collapsed}
                                            onToggleCollapsed={toggleCollapsed}
                                        />
                                        <main className="flex-1 min-w-0">
                                            <div className="max-w-[1320px] mx-auto px-4 md:px-8 py-6 md:py-8">
                                                <Suspense
                                                    fallback={<PageLoader />}
                                                >
                                                    <Routes>
                                                        {/* Public routes */}
                                                        <Route
                                                            path="/"
                                                            element={
                                                                <Dashboard />
                                                            }
                                                        />
                                                        <Route
                                                            path="/stocks/:symbol"
                                                            element={
                                                                <StockDetails />
                                                            }
                                                        />
                                                        <Route
                                                            path="/index/:symbol"
                                                            element={
                                                                <NSEIndexDetail />
                                                            }
                                                        />
                                                        <Route
                                                            path="/indices"
                                                            element={
                                                                <AllIndices />
                                                            }
                                                        />
                                                        <Route
                                                            path="/search"
                                                            element={
                                                                <StockSearch />
                                                            }
                                                        />
                                                        <Route
                                                            path="/screener"
                                                            element={
                                                                <StockScreener />
                                                            }
                                                        />
                                                        <Route
                                                            path="/login"
                                                            element={<Login />}
                                                        />
                                                        <Route
                                                            path="/contact"
                                                            element={<Contact />}
                                                        />
                                                        <Route
                                                            path="/learn"
                                                            element={<LearnStockMarket />}
                                                        />
                                                        <Route
                                                            path="/status"
                                                            element={<MarketStatusPage />}
                                                        />
                                                        <Route
                                                            path="/health"
                                                            element={<HealthPage />}
                                                        />
                                                        <Route
                                                            path="/privacy"
                                                            element={<PrivacyPolicy />}
                                                        />
                                                        <Route
                                                            path="/terms"
                                                            element={<TermsOfService />}
                                                        />

                                                        {/* Protected routes — redirects to /login if unauthenticated */}
                                                        <Route
                                                            path="/watchlist"
                                                            element={
                                                                <AuthGate>
                                                                    <Watchlist />
                                                                </AuthGate>
                                                            }
                                                        />
                                                        <Route
                                                            path="/portfolio"
                                                            element={
                                                                <AuthGate>
                                                                    <Portfolio />
                                                                </AuthGate>
                                                            }
                                                        />

                                                        {/* Catch-all */}
                                                        <Route
                                                            path="*"
                                                            element={
                                                                <Navigate
                                                                    to="/"
                                                                    replace
                                                                />
                                                            }
                                                        />
                                                    </Routes>
                                                </Suspense>
                                            </div>
                                        </main>
                                      </div>
                                      <Footer />
                                    </div>
                                </div>
                                <CookieConsent />
                                </PageBackground>
                        </BrowserRouter>
                    </ToastProvider>
                </AuthProvider>
            </ThemeProvider>
    );
}

export default App;
