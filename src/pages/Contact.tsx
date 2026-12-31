import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MessageSquare, Send, ArrowLeft, CheckCircle2 } from 'lucide-react';
import SEO from '../components/SEO';

export default function Contact() {
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <SEO
        title="Contact Us | LoveYouTools"
        description="Get in touch with LoveYouTools for support, tool suggestions, bug reports, or general feedback."
        url="https://loveyoutools.in/contact"
        schema={{
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://loveyoutools.in/' },
            { '@type': 'ListItem', position: 2, name: 'Contact', item: 'https://loveyoutools.in/contact' },
          ],
        }}
      />

      <Link
        to="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-text-secondary hover:text-accent mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Home
      </Link>

      <div className="mb-10">
        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-text-primary mb-3">
          Contact Us
        </h1>
        <p className="text-base sm:text-lg text-text-secondary max-w-2xl">
          Have a tool suggestion, bug report, or question about LoveYouTools? Send us a note below.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-1 space-y-4">
          <div className="bg-surface border border-border rounded-xl p-5">
            <div className="w-10 h-10 bg-accent-soft text-accent rounded-lg flex items-center justify-center mb-3">
              <Mail className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="font-bold text-sm text-text-primary mb-1">Email</h2>
            <a
              href="mailto:support@loveyoutools.in"
              className="text-sm text-text-secondary hover:text-accent transition-colors break-all"
            >
              support@loveyoutools.in
            </a>
          </div>
          <div className="bg-surface border border-border rounded-xl p-5">
            <div className="w-10 h-10 bg-accent-soft text-accent rounded-lg flex items-center justify-center mb-3">
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="font-bold text-sm text-text-primary mb-1">Feedback &amp; Bug Reports</h2>
            <p className="text-sm text-text-secondary leading-relaxed">
              Include the tool name and your browser or device so we can reproduce issues quickly.
            </p>
          </div>
        </div>

        <div className="md:col-span-2">
          {submitted ? (
            <div className="bg-surface border border-success/40 rounded-2xl p-10 text-center">
              <CheckCircle2 className="w-12 h-12 text-success mx-auto mb-4" aria-hidden="true" />
              <h2 className="text-2xl font-bold text-text-primary mb-2">Message Received</h2>
              <p className="text-sm text-text-secondary max-w-md mx-auto">
                Thank you for reaching out. For urgent inquiries, you can also email us directly at{' '}
                <a href="mailto:support@loveyoutools.in" className="text-accent font-medium hover:underline">
                  support@loveyoutools.in
                </a>
                .
              </p>
              <button
                type="button"
                onClick={() => setSubmitted(false)}
                className="mt-6 text-sm text-accent font-semibold hover:underline"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="bg-surface border border-border rounded-2xl p-6 sm:p-8 space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="fg">
                  <label htmlFor="contact-name" className="fl">
                    Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    className="fi"
                    placeholder="Your name"
                    required
                  />
                </div>
                <div className="fg">
                  <label htmlFor="contact-email" className="fl">
                    Email
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    className="fi"
                    placeholder="you@example.com"
                    required
                  />
                </div>
              </div>
              <div className="fg">
                <label htmlFor="contact-subject" className="fl">
                  Subject
                </label>
                <input
                  id="contact-subject"
                  type="text"
                  className="fi"
                  placeholder="How can we help?"
                  required
                />
              </div>
              <div className="fg">
                <label htmlFor="contact-message" className="fl">
                  Message
                </label>
                <textarea
                  id="contact-message"
                  className="fi min-h-[140px] py-3"
                  placeholder="Describe your question, feedback, or tool request..."
                  required
                />
              </div>
              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-accent hover:bg-accent-hover text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Send className="w-4 h-4" /> Send Message
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
