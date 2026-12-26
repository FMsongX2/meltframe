import Link from 'next/link';
import {Droplet} from 'lucide-react';

export default function GalleryHeader(){
  return <header><div className="nav"><Link href="/" className="brand"><Droplet fill="currentColor"/> MELTFRAME</Link><span className="tag">Every photo has a melting point.</span>
    <nav><Link href="/">Studio</Link><Link href="/gallery" aria-current="page">Gallery</Link><Link href="/benchmark">Benchmark</Link></nav>
  </div></header>;
}
