import gladeChat from './themes/glade/chat.webp';
import gladeGraph from './themes/glade/graph.webp';

/**
 * Images that themes use, by names that their CSS knows them by: an image
 * named glade-chat is var(--image-glade-chat) there.
 *
 * Themes don't refer to their image files directly, because images that
 * CSS refers to are put inside the stylesheet, and everyone would download
 * them with it. Images that are given here stay as separate files, which
 * are only loaded when a theme that uses them is.
 */
const IMAGES: Record<string, string> = {
    'glade-chat': gladeChat,
    'glade-graph': gladeGraph,
};

/**
 * Tells CSS where the images of themes are. Until this is called, themes
 * are shown without their images.
 */
export function registerThemeImages() {
    for (const [name, path] of Object.entries(IMAGES)) {
        document.documentElement.style.setProperty(
            `--image-${name}`,
            `url("${path}")`,
        );
    }
}
