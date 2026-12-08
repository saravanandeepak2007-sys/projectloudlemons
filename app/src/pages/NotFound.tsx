import { Page } from '../components/Shell';
import { Empty } from '../components/ui';
import { href } from '../lib/router';
export function NotFound() { return <Page narrow><Empty icon="search_off" title="Page not found" action={<a className="btn btn-lemon" href={href('/')}>Go to the home page</a>}>This link does not lead anywhere. If a guest or couple link stopped working, ask the photographer for a fresh one.</Empty></Page>; }
