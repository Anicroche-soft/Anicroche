import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { Y, trame, nouveau_doc } from './commun.js'
import { create_trame } from '../trame.js'

const JSON_PAGE = {
    version : 1,
    root    : {
        id       : 'root',
        type     : 'root',
        children : [
            {
                id      : 'T1',
                type    : 'texte',
                contenu : [
                    { type: 'titre', content: [ { type: 'text', text: 'Un titre' } ] },
                    { type: 'paragraphe', content: [
                        { type: 'text', text: 'Du texte ' },
                        { type: 'text', text: 'en gras', marks: [ { type: 'gras' } ] },
                        { type: 'text', text: ' puis normal.' }
                    ] },
                    { type: 'paragraphe', content: [] }
                ]
            },
            { id: 'G1', type: 'groupe', nom: 'Groupe', hidden: true, children: [] }
        ]
    }
}

test('copie JSON : aller-retour', () =>
{
    const doc = new Y.Doc()
    trame.from_json(doc, JSON_PAGE)
    assert.deepEqual(trame.to_json(doc), JSON_PAGE)
})

test('contraintes d\'un titre : un bloc, sans marques', () =>
{
    const titre = create_trame(Y, {
        nodes : {
            root  : { children: [ 'texte' ], max_children: 1 },
            texte : { properties: { contenu: { type: 'rich_text', blocks: [ 'paragraphe' ], max_blocks: 1 } } }
        }
    })
    const doc = new Y.Doc()
    trame.from_json(doc, JSON_PAGE)
    assert.deepEqual(titre.to_json(doc).root.children, [ {
        id      : 'T1',
        type    : 'texte',
        contenu : [ { type: 'paragraphe', content: [ { type: 'text', text: 'Un titre Du texte en gras puis normal.' } ] } ]
    } ])
})

test('nœud de texte neuf et modification du fragment', () =>
{
    const doc = nouveau_doc()
    const id  = trame.add(doc, { type: 'texte' })
    const fragment = doc.getMap('nodes').get(id).get('contenu')
    assert.ok(fragment instanceof Y.XmlFragment)
    const p = new Y.XmlElement('inconnu')
    fragment.push([ p ])
    p.push([ new Y.XmlText('Bonjour') ])
    assert.deepEqual(trame.to_json(doc).root.children[0].contenu, [ { type: 'paragraphe', content: [ { type: 'text', text: 'Bonjour' } ] } ])
})

test('migrations et version plus récente', () =>
{
    const doc = nouveau_doc()
    trame.add(doc, { type: 'groupe' })
    const v2 = create_trame(Y, {
        version    : 2,
        nodes      : trame.schema.nodes,
        migrations : { 2: (d) => d.getMap('nodes').forEach(n => n.get('type') === 'groupe' && n.set('nom', 'migré')) }
    })
    assert.equal(v2.migrate(doc), true)
    assert.equal(doc.getMap('meta').get('version'), 2)
    assert.equal(v2.to_json(doc).root.children[0].nom, 'migré')
    assert.equal(trame.migrate(doc), false)
})

test('schéma invalide', () =>
{
    assert.throws(() => create_trame(Y, { nodes: {} }), /racine/)
    assert.throws(() => create_trame(Y, { nodes: { root: { children: [ 'x' ] } } }), /inconnu/)
    assert.throws(() => create_trame(Y, { nodes: { root: {}, t: { properties: { id: 'text' } } } }), /réservé/)
    assert.throws(() => create_trame({}, { nodes: { root: {} } }), /Yjs/)
})

test('instance : posée à la création, renouvelée par from_json', () =>
{
    const doc = new Y.Doc()
    trame.init(doc)
    const premiere = trame.instance(doc)
    trame.init(doc)
    assert.equal(trame.instance(doc), premiere)
    const copie = new Y.Doc()
    trame.from_json(copie, trame.to_json(doc))
    assert.ok(trame.instance(copie) && trame.instance(copie) !== premiere)
})
