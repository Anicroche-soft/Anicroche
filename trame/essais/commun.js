import * as Y from 'yjs'
import { create_trame } from '../trame.js'

export { Y }

export const SCHEMA = {
    version : 1,
    nodes   : {
        root   : { children: [ 'groupe', 'texte' ] },
        groupe : { children: [ 'groupe', 'texte' ], properties: { nom: { type: 'text', default: '' } } },
        texte  : { properties: { contenu: { type: 'rich_text', blocks: [ 'paragraphe', 'titre' ], marks: [ 'gras' ] } } }
    }
}

export const trame = create_trame(Y, SCHEMA)

export const nouveau_doc = () =>
{
    const doc = new Y.Doc()
    trame.init(doc)
    return doc
}

// Copie d'un document, puis échange des modifications de deux documents
export const copier = (doc) =>
{
    const copie = new Y.Doc()
    Y.applyUpdate(copie, Y.encodeStateAsUpdate(doc))
    return copie
}

export const synchroniser = (a, b) =>
{
    const vers_b = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b))
    const vers_a = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
    Y.applyUpdate(b, vers_b)
    Y.applyUpdate(a, vers_a)
}

// Arbre résolu sous forme d'identifiants imbriqués, pour comparer
export const forme = (doc, t = trame) =>
{
    const parcourir = (noeud) => noeud.children.length ? { [noeud.id]: noeud.children.map(parcourir) } : noeud.id
    return parcourir(t.resolve(doc).root)
}
