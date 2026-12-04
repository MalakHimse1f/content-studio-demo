import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Raw HTML in a reply is never rendered, and remote pictures are shown as links so nothing loads on its own.
export const Markdown = memo(function Markdown({ text, blocks }: { text: string; blocks?: Components }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
          img: ({ node: _, src, alt }) => (typeof src === 'string' && src.startsWith('/media/') ? <img src={src} alt={alt ?? ''} /> : <a href={String(src)} target="_blank" rel="noreferrer noopener">{alt || 'picture'}</a>),
          ...blocks,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
