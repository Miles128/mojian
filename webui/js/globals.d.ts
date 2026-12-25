export {};

declare global {
    interface Window {
        __TAURI__?: {
            core: {
                invoke<T = any>(cmd: string, args?: Record<string, unknown>): Promise<T>;
                convertFileSrc(filePath: string, protocol?: string): string;
            };
            event: {
                listen<T = any>(
                    event: string,
                    handler: (event: { payload: T }) => void
                ): Promise<() => void>;
            };
            window: {
                getCurrentWindow(): {
                    onCloseRequested(
                        handler: (event: { preventDefault(): void }) => void | Promise<void>
                    ): Promise<() => void>;
                };
            };
            webview: {
                getCurrentWebview(): {
                    setZoom(scaleFactor: number): Promise<void>;
                };
            };
        };
    }
}
