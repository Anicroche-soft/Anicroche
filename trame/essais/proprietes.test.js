import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { Y } from './commun.js'
import { create_trame } from '../trame.js'

// La racine impose à ses enfants d'être positionnés, et limite leur mode de largeur ; dans une
// boîte, ils retrouvent les options de leur type
const SCHEMA = {
    version : 1,
    nodes   : {
        root  : {
            children         : [ 'boite', 'texte' ],
            child_properties : { positionne: { fixed: true }, mode: { values: [ 'fixe', 'contenu' ] } }
        },
        boite : { children: [ 'boite', 'texte' ], properties: { positionne: { type: 'boolean', default: false }, mode: { type: 'text', values: [ 'fixe', 'contenu', 'contenant' ], default: 'contenant' } } },
        texte : { properties: { positionne: { type: 'boolean', default: false }, mode: { type: 'text', values: [ 'fixe', 'contenu', 'contenant' ], default: 'contenant' } } }
    }
}

const trame = create_trame(Y, SCHEMA)

test('options imposées aux enfants', () =>
{
    const doc = new Y.Doc()
    trame.init(doc)
    const boite = trame.add(doc, { type: 'boite', properties: { positionne: false } })
    const texte = trame.add(doc, { type: 'texte', parent: boite, properties: { mode: 'contenant' } })

    assert.equal(trame.read(doc, boite, 'positionne'), true)
    assert.equal(trame.read(doc, boite, 'mode'), 'fixe')
    assert.equal(trame.properties(doc, boite).mode.default, 'fixe')
    assert.equal(trame.read(doc, texte, 'positionne'), false)
    assert.equal(trame.read(doc, texte, 'mode'), 'contenant')

    // Sorti de la boîte, le texte suit les options de la racine
    trame.move(doc, texte, 'root')
    assert.equal(trame.read(doc, texte, 'positionne'), true)
    assert.equal(trame.read(doc, texte, 'mode'), 'fixe')
    const json = trame.to_json(doc)
    assert.equal(json.root.children[1].positionne, true)
})

test('options des enfants invalides', () =>
{
    assert.throws(() => create_trame(Y, { nodes: { root: { child_properties: { x: { inconnue: 1 } } } } }), /option inconnue/)
    assert.throws(() => create_trame(Y, { nodes: { root: { child_properties: { x: { values: [] } } } } }), /au moins une valeur/)
})
