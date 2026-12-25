import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  capabilityDeniedMessage,
  isToolAllowedByCapability,
  isToolAvailableUnderPermissions,
  requiredCapabilityForTool,
} from '../src/services/agent/toolPermissions.js'

test('classifies tools into readonly, workspace and full capability tiers', () => {
  assert.equal(requiredCapabilityForTool('list_files'), 'readonly')
  assert.equal(requiredCapabilityForTool('academic_search'), 'readonly')
  assert.equal(requiredCapabilityForTool('web_search'), 'readonly')
  assert.equal(requiredCapabilityForTool('run_js'), 'readonly')
  assert.equal(requiredCapabilityForTool('import_ky_bundle'), 'readonly')
  assert.equal(requiredCapabilityForTool('write_file'), 'workspace')
  assert.equal(requiredCapabilityForTool('list_archive'), 'readonly')
  assert.equal(requiredCapabilityForTool('move_file'), 'workspace')
  assert.equal(requiredCapabilityForTool('mkdir'), 'workspace')
  assert.equal(requiredCapabilityForTool('zip_files'), 'workspace')
  assert.equal(requiredCapabilityForTool('unzip_file'), 'workspace')
  assert.equal(requiredCapabilityForTool('phone_list_archive'), 'full')
  assert.equal(requiredCapabilityForTool('browser_open'), 'workspace')
  assert.equal(requiredCapabilityForTool('mcp_github_create_issue'), 'workspace')
  assert.equal(requiredCapabilityForTool('phone_list_dir'), 'full')
  assert.equal(requiredCapabilityForTool('run_shell_command'), 'full')
  assert.equal(requiredCapabilityForTool('tap_ui_node'), 'full')
  assert.equal(requiredCapabilityForTool('get_device_status'), 'full')
  assert.equal(requiredCapabilityForTool('future_unclassified_tool'), 'full')
})

test('capability tier is a hard ceiling and deny policy always blocks', () => {
  assert.equal(isToolAllowedByCapability('write_file', 'readonly'), false)
  assert.equal(isToolAllowedByCapability('write_file', 'workspace'), true)
  assert.equal(isToolAllowedByCapability('run_shell_command', 'workspace'), false)
  assert.equal(isToolAllowedByCapability('run_shell_command', 'full'), true)
  assert.equal(
    isToolAvailableUnderPermissions('write_file', 'workspace', { write_file: 'deny' }),
    false
  )
  assert.equal(
    isToolAvailableUnderPermissions('write_file', 'readonly', { write_file: 'auto' }),
    false
  )
  assert.match(capabilityDeniedMessage('run_shell_command', 'workspace'), /完整权限.*工作区创作/)
})
