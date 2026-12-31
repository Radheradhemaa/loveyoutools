import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import SEO from '../components/SEO';

export default function Privacy() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <SEO
        title="Privacy Policy | LoveYouTools"
        description="Privacy Policy for LoveYouTools explaining browser-local file processing, optional external library/model downloads, cookies, and advertising disclosures."
        url="https://loveyoutools.in/privacy"
        schema={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
            { '@type': 'ListItem', position: 2, name: 'Privacy Policy', item: 'https://loveyoutools.in/privacy' },
          ],
        }}
      />

      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-text-secondary hover:text-accent mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Home
      </Link>

      <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-text-primary mb-4">
        Privacy Policy
      </h1>
      <p className="text-sm text-text-secondary mb-8">Last Updated: April 19, 2026</p>

      <div className="prose prose-base sm:prose-lg dark:prose-invert max-w-none space-y-6 text-text-secondary prose-headings:text-text-primary prose-a:text-accent">
        <p>
          At <strong>LoveYouTools</strong> (https://loveyoutools.in/), protecting visitor privacy is a core priority. This policy explains how tools handle files, when network requests occur, and how cookies or advertising technologies may be used.
        </p>

        <h2>1. Browser-Local Processing &amp; Network Requests</h2>
        <p>
          Most LoveYouTools utilities (such as PDF editors, image resizers, calculators, and text converters) are engineered to process your files and inputs <strong>locally inside your web browser</strong> using JavaScript and WebAssembly. For those client-side tools, your uploaded documents and images are not stored on LoveYouTools servers.
        </p>
        <p>
          Some tools and site features may make standard network requests to external CDNs or services when needed—for example, to load Google Fonts, open-source WebAssembly/AI model weights cached by your browser, or run internet speed tests and public link previews. Please avoid entering highly confidential credentials into any online utility unless you have verified it operates completely offline for your needs.
        </p>

        <h2>2. Local Browser Storage</h2>
        <p>
          LoveYouTools stores small preferences locally in your browser (such as light/dark theme selection, recently opened tools, and saved tool drafts like letterhead templates where you choose to keep them). You can clear this data at any time through your browser settings.
        </p>

        <h2>3. Cookies and Advertising Partners</h2>
        <p>
          Like many free web platforms, LoveYouTools may display advertisements served by third-party networks, including Google AdSense. Third-party vendors may use cookies (such as Google&apos;s DART cookie), JavaScript, or web beacons to deliver and measure ads based on prior visits. You can review Google&apos;s advertising policies and opt-out controls at{' '}
          <a href="https://policies.google.com/technologies/ads" target="_blank" rel="noopener noreferrer">
            https://policies.google.com/technologies/ads
          </a>
          .
        </p>

        <h2>4. Your Data Protection Rights (GDPR &amp; CCPA)</h2>
        <p>
          Depending on your location, you may have rights to access, correct, delete, or restrict personal data held about you, and to opt out of personalized advertising cookies. LoveYouTools does not require account registration and does not sell personal information.
        </p>

        <h2>5. Children&apos;s Information</h2>
        <p>
          LoveYouTools does not knowingly collect personal information from children. Parents and guardians are encouraged to guide children&apos;s internet usage.
        </p>

        <h2>6. Contact &amp; Updates</h2>
        <p>
          If you have questions about this Privacy Policy, please contact us via our{' '}
          <Link to="/contact">Contact page</Link> or email{' '}
          <a href="mailto:support@loveyoutools.in">support@loveyoutools.in</a>. We may update this page periodically when site features change.
        </p>
      </div>
    </div>
  );
}
