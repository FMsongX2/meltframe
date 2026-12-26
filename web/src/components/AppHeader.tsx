import Link from 'next/link';
import {Droplet} from 'lucide-react';

type HeaderProps={active:'studio'|'gallery'|'benchmark';actions?:React.ReactNode};

export default function AppHeader({active,actions}:HeaderProps){
  return <header><div className="nav">
    <Link href="/" className="brand"><Droplet fill="currentColor"/> MELTFRAME</Link>
    <span className="tag">Every photo has a melting point.</span>
    <nav>
      <Link href="/" aria-current={active==='studio'?'page':undefined}>Studio</Link>
      <Link href="/gallery" aria-current={active==='gallery'?'page':undefined}>Gallery</Link>
      <Link href="/benchmark" aria-current={active==='benchmark'?'page':undefined}>Benchmark</Link>
    </nav>
    {actions&&<div className="nav-actions">{actions}</div>}
  </div></header>;
}
