import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Layout from './components/Layout';
import Home from './pages/Home';
import ToolPage from './pages/ToolPage';
import About from './pages/About';
import Contact from './pages/Contact';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Blog from './pages/Blog';
import BlogPost from './pages/BlogPost';
import Disclaimer from './pages/Disclaimer';
import ScrollToTop from './components/ScrollToTop';
import { FocusModeProvider } from './contexts/FocusModeContext';
import { categories } from './data/tools';

interface AppErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-bg text-text-primary p-6">
          <div className="max-w-md w-full bg-surface border border-border rounded-2xl p-6 text-center shadow-sm">
            <h1 className="text-xl font-bold mb-2">Unable to display this view</h1>
            <p className="text-sm text-text-secondary mb-5">
              Please reload the page to continue using LoveYouTools.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn bp"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <HelmetProvider>
      <FocusModeProvider>
        <Router>
          <ScrollToTop />
          <AppErrorBoundary>
            <Routes>
              <Route path="/" element={<Layout />}>
                <Route index element={<Home />} />
                {categories.map((cat) => (
                  <Route
                    key={cat.id}
                    path={cat.id}
                    element={<Home categoryProp={cat.id} />}
                  />
                ))}
                {categories.map((cat) => (
                  <Route
                    key={`${cat.id}-tools`}
                    path={`${cat.id}-tools`}
                    element={<Home categoryProp={cat.id} />}
                  />
                ))}
                <Route path="about" element={<About />} />
                <Route path="contact" element={<Contact />} />
                <Route path="privacy" element={<Privacy />} />
                <Route path="terms" element={<Terms />} />
                <Route path="disclaimer" element={<Disclaimer />} />
                <Route path="blog" element={<Blog />} />
                <Route path="blog/:id" element={<BlogPost />} />
                <Route path="tool/:id" element={<ToolPage />} />
                <Route path=":id" element={<ToolPage />} />
                <Route path="*" element={<ToolPage />} />
              </Route>
            </Routes>
          </AppErrorBoundary>
        </Router>
      </FocusModeProvider>
    </HelmetProvider>
  );
}
