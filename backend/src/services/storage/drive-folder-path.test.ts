import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
	missingDriveFolderMessage,
	pathWithoutRootName,
	pickChildFolder,
} from './drive-folder-path.ts'

describe('Drive folder path', () => {
	it('drops the configured root folder name from the front of a path', () => {
		assert.equal(pathWithoutRootName('trips/2018/day', 'Trips'), '2018/day')
		assert.equal(pathWithoutRootName('2018/day', 'trips'), null)
		assert.equal(pathWithoutRootName('trips', 'trips'), null)
	})

	it('matches a child folder by case and surrounding spaces', () => {
		const children = [{ id: '1', name: 'Macedonia-2018' }, { id: '2', name: '2018' }]
		assert.equal(pickChildFolder(children, 'macedonia-2018')?.id, '1')
		assert.equal(pickChildFolder([{ id: '3', name: ' 2018-09-28 ' }], '2018-09-28')?.id, '3')
		assert.equal(pickChildFolder(children, 'missing'), null)
	})

	it('names the Drive folder it searched and any path that does match', () => {
		const message = missingDriveFolderMessage({
			rootName: 'Gallery',
			foundPath: 'trips',
			missingName: '2018',
			leafName: '2018-09-28',
			siblings: ['macedonia'],
			suggestions: ['trips/macedonia/macedonia-2018-09-28'],
		})
		assert.match(message, /No folder "2018" inside "Gallery\/trips"/)
		assert.match(message, /Folders there: macedonia/)
		assert.match(message, /trips\/macedonia\/macedonia-2018-09-28/)
	})
})
