
import _ from 'underscore';

// Every sprite definition in client/sprites/*.json is bundled at build time.
var modules = import.meta.glob('../sprites/*.json', { eager: true, import: 'default' });

var sprites = {};

_.each(modules, function(sprite) {
    sprites[sprite.id] = sprite;
});

export default sprites;
