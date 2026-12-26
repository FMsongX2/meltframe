import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'MELTFRAME — Interactive Photo Melting Studio',description:'Every photo has a melting point.'};
export default function RootLayout({children}:{children:React.ReactNode}){
  return <html lang="en"><body>{children}</body></html>;
}
