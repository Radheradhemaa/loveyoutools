import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Zap, Globe, Heart } from 'lucide-react';
import SEO from '../components/SEO';

export default function About() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <SEO
        title="About Us | LoveYouTools"
        description="Learn about LoveYouTools, our mission to build fast, free, browser-based PDF, image, document, developer, and calculator utilities."
        url="https://loveyoutools.in/about"
        schema={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
            { '@type': 'ListItem', position: 2, name: 'About Us', item: 'https://loveyoutools.in/about' },
          ],
        }}
      />

      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-text-secondary hover:text-accent mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Home
      </Link>

      <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-text-primary mb-6">
        About LoveYouTools
      </h1>
      <p className="text-base sm:text-lg text-text-secondary leading-relaxed mb-10">
        LoveYouTools is a free online multi-tool platform built to help students, professionals, creators, and developers complete everyday PDF, image, document, writing, and calculation tasks directly in their web browser—without installing heavy software or creating an account.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-12">
        <div className="bg-surface border border-border rounded-xl p-5 space-y-2">
          <ShieldCheck className="w-5 h-5 text-accent" aria-hidden="true" />
          <h2 className="font-bold text-base text-text-primary">Browser-First Design</h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Most of our converters, editors, and calculators run locally in your browser using JavaScript and WebAssembly so your files stay on your device whenever possible.
          </p>
        </div>
        <div className="bg-surface border border-border rounded-xl p-5 space-y-2">
          <Zap className="w-5 h-5 text-accent" aria-hidden="true" />
          <h2 className="font-bold text-base text-text-primary">Free &amp; Accessible</h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Every utility on LoveYouTools is free to open and use with no forced logins, subscriptions, or added output watermarks.
          </p>
        </div>
        <div className="bg-surface border border-border rounded-xl p-5 space-y-2">
          <Globe className="w-5 h-5 text-accent" aria-hidden="true" />
          <h2 className="font-bold text-base text-text-primary">Built for Everyday Devices</h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Tools are designed to adapt smoothly across desktop computers, laptops, tablets, and mobile phones.
          </p>
        </div>
        <div className="bg-surface border border-border rounded-xl p-5 space-y-2">
          <Heart className="w-5 h-5 text-accent" aria-hidden="true" />
          <h2 className="font-bold text-base text-text-primary">Practical Transparency</h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Some features rely on browser downloads (such as web fonts or open-source AI model files) or external network checks (like speed tests), which we disclose openly in our Privacy Policy.
          </p>
        </div>
      </div>

      <div className="bg-bg-secondary border border-border rounded-2xl p-6 sm:p-8 space-y-4">
        <h2 className="text-xl font-bold text-text-primary">Suggestions &amp; Feedback</h2>
        <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
          We regularly add new utilities and refine existing tools based on real workflows. If you notice an issue or would like to suggest a new tool, please reach out through our{' '}
          <Link to="/contact" className="text-accent font-semibold hover:underline">
            Contact page
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
