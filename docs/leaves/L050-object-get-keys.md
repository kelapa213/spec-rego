# L050-object-get-keys

`object.get(object, key, default)` looks a key up, and `object.get(object, path, default)` walks a path
through objects by key, arrays by integer index and sets by membership, answering the default at the
first step that cannot be taken and the object itself for an empty path. `object.keys(object)` is the
set of its keys.
