import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { Y, copier, synchroniser } from './commun.js'
import { create_trame } from '../trame.js'

const SCHEMA = {
    version : 1,
    nodes   : {
        root  : { children: [ 'boite' ] },
        boite : {
            properties : {
                fonds : {
                    type      : 'list',
                    max_items : 3,
                    fields    : {
                        couleur : { type: 'text', default: '#ffffff' },
                        opacite : { type: 'number', default: 1, min: 0, max: 1 },
                        visible : { type: 'boolean', default: true }
                    }
                }
            }
        }
    }
}

const trame = create_trame(Y, SCHEMA)

const nouveau = () =>
{
    const doc = new Y.Doc()
    trame.init(doc)
    return doc
}

test('liste : ajout, modification, déplacement et suppression', () =>
{
    const doc = nouveau()
    const id  = trame.add(doc, { type: 'boite' })
    assert.deepEqual(trame.read(doc, id, 'fonds'), [])

    trame.list_insert(doc, id, 'fonds', null, { couleur: '#ff0000' })
    trame.list_insert(doc, id, 'fonds', 0, { couleur: '#00ff00', opacite: 5 })
    assert.deepEqual(trame.read(doc, id, 'fonds'), [
        { couleur: '#00ff00', opacite: 1, visible: true },
        { couleur: '#ff0000', opacite: 1, visible: true }
    ])

    trame.list_update(doc, id, 'fonds', 1, { visible: false, opacite: 0.5 })
    trame.list_move(doc, id, 'fonds', 1, 0)
    assert.deepEqual(trame.read(doc, id, 'fonds').map(fond => [ fond.couleur, fond.visible, fond.opacite ]), [ [ '#ff0000', false, 0.5 ], [ '#00ff00', true, 1 ] ])

    trame.list_remove(doc, id, 'fonds', 0)
    assert.deepEqual(trame.read(doc, id, 'fonds').map(fond => fond.couleur), [ '#00ff00' ])

    // Au plus max_items éléments
    trame.list_insert(doc, id, 'fonds')
    trame.list_insert(doc, id, 'fonds')
    assert.equal(trame.list_insert(doc, id, 'fonds'), false)
    assert.equal(trame.read(doc, id, 'fonds').length, 3)
})

test('liste : déplacement d éléments lus seulement (min_items)', () =>
{
    const minimum = create_trame(Y, { nodes: { root: { children: [ 'b' ] }, b: { properties: { l: { type: 'list', min_items: 2, fields: { c: { type: 'text', default: 'a' } } } } } } })
    const doc     = new Y.Doc()
    minimum.init(doc)
    const id = minimum.add(doc, { type: 'b' })
    minimum.list_update(doc, id, 'l', 1, { c: 'b' })
    minimum.list_move(doc, id, 'l', 1, 0)
    assert.deepEqual(minimum.read(doc, id, 'l').map(element => element.c), [ 'b', 'a' ])

    const autre = new Y.Doc()
    minimum.init(autre)
    const seul = minimum.add(autre, { type: 'b' })
    minimum.list_move(autre, seul, 'l', 1, 0)
    assert.equal(minimum.read(autre, seul, 'l').length, 2)
})

test('liste : copie JSON et modifications simultanées', () =>
{
    const doc = nouveau()
    const id  = trame.add(doc, { type: 'boite', properties: { fonds: [ { couleur: '#123456' } ] } })
    const copie = new Y.Doc()
    trame.from_json(copie, trame.to_json(doc))
    assert.deepEqual(trame.to_json(copie).root.children[0].fonds, [ { couleur: '#123456', opacite: 1, visible: true } ])

    const autre = copier(doc)
    trame.list_insert(doc, id, 'fonds', null, { couleur: '#aaaaaa' })
    trame.list_update(autre, id, 'fonds', 0, { opacite: 0.25 })
    synchroniser(doc, autre)
    assert.deepEqual(trame.read(doc, id, 'fonds'), trame.read(autre, id, 'fonds'))
    assert.deepEqual(trame.read(doc, id, 'fonds').map(fond => [ fond.couleur, fond.opacite ]), [ [ '#123456', 0.25 ], [ '#aaaaaa', 1 ] ])
})

test('liste imposée et schéma invalide', () =>
{
    const fige = create_trame(Y, { nodes: { root: { children: [ 'b' ] }, b: { properties: { l: { type: 'list', fixed: [], fields: { c: 'text' } } } } } })
    const doc  = new Y.Doc()
    fige.init(doc)
    const id = fige.add(doc, { type: 'b', properties: { l: [ { c: 'x' } ] } })
    assert.deepEqual(fige.read(doc, id, 'l'), [])
    assert.equal(fige.list_insert(doc, id, 'l'), false)
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { l: { type: 'list', fields: {} } } } } }), /au moins un champ/)
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { l: { type: 'list', fields: { t: { type: 'rich_text', blocks: [ 'p' ] } } } } } } }), /champ simple/)
})

test('liste : nombre minimal d\'éléments', () =>
{
    const schema = { nodes: { root: { properties: { fond: { type: 'list', min_items: 1, max_items: 1, fields: { couleur: { type: 'text', default: '#ffffff' } } } } } } }
    const t   = create_trame(Y, schema)
    const doc = new Y.Doc()
    t.init(doc)
    assert.deepEqual(t.read(doc, 'root', 'fond'), [ { couleur: '#ffffff' } ])
    t.list_update(doc, 'root', 'fond', 0, { couleur: '#000000' })
    assert.deepEqual(t.read(doc, 'root', 'fond'), [ { couleur: '#000000' } ])
    t.list_remove(doc, 'root', 'fond', 0)
    assert.equal(t.list_insert(doc, 'root', 'fond'), false)
    assert.deepEqual(t.read(doc, 'root', 'fond'), [ { couleur: '#000000' } ])
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { l: { type: 'list', min_items: 2, max_items: 1, fields: { c: 'text' } } } } } }), /min_items/)
})

test('liste : valeur par défaut tant qu elle n a jamais été écrite', () =>
{
    const avec_defaut = create_trame(Y, { nodes: {
        root  : { children: [ 'texte' ] },
        texte : { properties: { peintures: { type: 'list', default: { couleur: '#000000' }, fields: {
            couleur : { type: 'text', default: '#d9d9d9' },
            opacite : { type: 'number', default: 1 }
        } } } }
    } })
    const doc = new Y.Doc()
    avec_defaut.init(doc)

    // Lue sans être écrite, ni enregistrée à la création
    const id = avec_defaut.add(doc, { type: 'texte' })
    assert.deepEqual(avec_defaut.read(doc, id, 'peintures'), [ { couleur: '#000000', opacite: 1 } ])
    assert.equal(doc.getMap('nodes').get(id).has('peintures'), false)
    const egal = avec_defaut.add(doc, { type: 'texte', properties: { peintures: [ { couleur: '#000000', opacite: 1 } ] } })
    assert.equal(doc.getMap('nodes').get(egal).has('peintures'), false)

    // Modifiée, elle part de sa valeur par défaut
    avec_defaut.list_update(doc, id, 'peintures', 0, { opacite: 0.5 })
    assert.deepEqual(avec_defaut.read(doc, id, 'peintures'), [ { couleur: '#000000', opacite: 0.5 } ])

    // Vidée, elle reste vide, et une liste vide se garde à la création et dans une copie
    avec_defaut.list_remove(doc, id, 'peintures', 0)
    assert.deepEqual(avec_defaut.read(doc, id, 'peintures'), [])
    const vide = avec_defaut.add(doc, { type: 'texte', properties: { peintures: [] } })
    assert.deepEqual(avec_defaut.read(doc, vide, 'peintures'), [])
    const copie = new Y.Doc()
    avec_defaut.from_json(copie, avec_defaut.to_json(doc))
    assert.deepEqual(avec_defaut.to_json(copie).root.children.map(noeud => noeud.peintures.length), [ 0, 1, 0 ])

    // Un ajout à une liste jamais écrite garde ses éléments par défaut
    const ajout = avec_defaut.add(doc, { type: 'texte' })
    avec_defaut.list_insert(doc, ajout, 'peintures', 0, { couleur: '#ff0000' })
    assert.deepEqual(avec_defaut.read(doc, ajout, 'peintures').map(peinture => peinture.couleur), [ '#ff0000', '#000000' ])

    assert.throws(() => create_trame(Y, { nodes: { root: { children: [ 'b' ] }, b: { properties: { l: { type: 'list', default: [ 1 ], fields: { c: 'text' } } } } } }), /default/)
})

test('liste dans une liste : lecture, écriture, déplacement et copie JSON', () =>
{
    const imbriquee = create_trame(Y, { nodes: {
        root  : { children: [ 'forme' ] },
        forme : { properties: { regions: { type: 'list', fields: {
            contour   : { type: 'text', default: '' },
            peintures : { type: 'list', fields: {
                couleur : { type: 'text', default: '#d9d9d9' },
                opacite : { type: 'number', default: 1, min: 0, max: 1 }
            } }
        } } } }
    } })
    const doc = new Y.Doc()
    imbriquee.init(doc)
    const id = imbriquee.add(doc, { type: 'forme', properties: { regions: [ { contour: 'a', peintures: [ { couleur: '#ff0000', opacite: 3 } ] } ] } })
    assert.deepEqual(imbriquee.read(doc, id, 'regions'), [ { contour: 'a', peintures: [ { couleur: '#ff0000', opacite: 1 } ] } ])

    // Sans liste donnée, la sienne par défaut (vide), non enregistrée ; une liste vide se garde
    imbriquee.list_insert(doc, id, 'regions', null, { contour: 'b' })
    imbriquee.list_insert(doc, id, 'regions', null, { contour: 'c', peintures: [] })
    assert.equal(doc.getMap('nodes').get(id).get('regions').get(1).has('peintures'), false)
    assert.deepEqual(imbriquee.read(doc, id, 'regions').map(region => region.peintures), [ [ { couleur: '#ff0000', opacite: 1 } ], [], [] ])

    // Remplacée en entier, ou ramenée à sa valeur par défaut
    imbriquee.list_update(doc, id, 'regions', 1, { peintures: [ { opacite: 0.5 }, { couleur: '#00ff00' } ] })
    imbriquee.list_update(doc, id, 'regions', 0, { peintures: null })
    assert.deepEqual(imbriquee.read(doc, id, 'regions').map(region => region.peintures), [
        [],
        [ { couleur: '#d9d9d9', opacite: 0.5 }, { couleur: '#00ff00', opacite: 1 } ],
        []
    ])

    // Un élément déplacé garde sa liste
    imbriquee.list_move(doc, id, 'regions', 1, 0)
    assert.deepEqual(imbriquee.read(doc, id, 'regions')[0], { contour: 'b', peintures: [ { couleur: '#d9d9d9', opacite: 0.5 }, { couleur: '#00ff00', opacite: 1 } ] })

    const copie = new Y.Doc()
    imbriquee.from_json(copie, imbriquee.to_json(doc))
    assert.deepEqual(imbriquee.to_json(copie).root.children[0].regions, imbriquee.read(doc, id, 'regions'))
    assert.throws(() => create_trame(Y, { nodes: { root: { properties: { l: { type: 'list', fields: { m: { type: 'list', fields: {} } } } } } } }), /au moins un champ/)
})
