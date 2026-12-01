import { RpcTarget } from 'capnweb';
import type { EvalResult, GuestApi, HostTools } from './api';
import { JsRepl } from './repl';

/**
 * What sandbox-guest exposes to host.
 */
export class Guest extends RpcTarget implements GuestApi {
    private readonly repl = new JsRepl();

    evalJs(code: string, tools?: HostTools): Promise<EvalResult> {
        return this.repl.eval(code, tools);
    }

    /**
     * Stops processes that guest started.
     */
    close(): void {
        this.repl.close();
    }
}
